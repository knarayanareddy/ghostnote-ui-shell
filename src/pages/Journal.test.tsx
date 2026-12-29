import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import Journal from "@/pages/Journal";
import { TooltipProvider } from "@/components/ui/tooltip";

const rpc = vi.fn();

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: (...args: unknown[]) => rpc(...args),
    auth: {
      getSession: vi.fn(async () => ({ data: { session: null }, error: null })),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
    },
  },
}));

vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ status: "ready", userId: "user-1", error: null, retry: vi.fn() }),
}));

const makeNote = (index: number) => ({
  id: `note-${index}`,
  body: `Kind note number ${index}`,
  tag: null,
  delivered_at: new Date(Date.UTC(2026, 0, 1, 0, index)).toISOString(),
  opened_at: null,
});

const makeNotes = (count: number, start = 0) =>
  Array.from({ length: count }, (_, index) => makeNote(start + index));

function renderJournal() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <MemoryRouter>
          <Journal />
        </MemoryRouter>
      </TooltipProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  rpc.mockReset();
});

describe("Journal paging", () => {
  it("asks for one extra row to detect the end of the journal", async () => {
    rpc.mockResolvedValueOnce({ data: makeNotes(50), error: null });

    renderJournal();

    expect(await screen.findByText("Kind note number 0")).toBeInTheDocument();
    expect(rpc).toHaveBeenCalledWith("get_my_journal", { p_limit: 51, p_offset: 0 });
    expect(screen.queryByRole("button", { name: "Show older notes" })).not.toBeInTheDocument();
  });

  it("shows 'Show older notes' when the server has more than one page", async () => {
    rpc.mockResolvedValueOnce({ data: makeNotes(51), error: null });

    renderJournal();

    expect(await screen.findByText("Kind note number 0")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Show older notes" })).toBeInTheDocument();
    // The extra probe row must not be rendered as part of this page.
    expect(screen.queryByText("Kind note number 50")).not.toBeInTheDocument();
  });

  it("pages with p_offset and keeps the current notes on screen while loading", async () => {
    const firstPage = makeNotes(51);
    const secondPageRows = makeNotes(10, 50);
    let resolveSecondPage!: (value: { data: typeof secondPageRows; error: null }) => void;
    const secondPage = new Promise<{ data: typeof secondPageRows; error: null }>((resolve) => {
      resolveSecondPage = resolve;
    });

    rpc.mockImplementation((_fn: string, args: { p_offset: number }) =>
      args.p_offset === 0 ? Promise.resolve({ data: firstPage, error: null }) : secondPage,
    );

    renderJournal();

    expect(await screen.findByText("Kind note number 0")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Show older notes" }));

    await waitFor(() =>
      expect(rpc).toHaveBeenCalledWith("get_my_journal", { p_limit: 51, p_offset: 50 }),
    );
    // The previous page stays mounted; no full-screen loader replaces it.
    expect(screen.getByText("Kind note number 0")).toBeInTheDocument();
    expect(screen.queryByText("Loading your journal…")).not.toBeInTheDocument();

    resolveSecondPage({ data: secondPageRows, error: null });

    expect(await screen.findByText("Kind note number 59")).toBeInTheDocument();
    expect(screen.getByText("Kind note number 0")).toBeInTheDocument();
    // 10 more rows (no probe row) means the journal ends here.
    expect(screen.queryByRole("button", { name: "Show older notes" })).not.toBeInTheDocument();
  });
});
