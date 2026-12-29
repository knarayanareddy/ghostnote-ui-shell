import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Write from "@/pages/Write";

const insert = vi.fn();

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({ insert: (...args: unknown[]) => insert(...args) }),
  },
}));

vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ userId: "user-1", status: "ready", error: null, retry: vi.fn() }),
}));

const VALID_NOTE = "Whatever you are carrying today, you are carrying it well.";

function renderWrite() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <Write />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function fillValidNote() {
  fireEvent.change(screen.getByLabelText("Your note"), { target: { value: VALID_NOTE } });
  fireEvent.click(screen.getByRole("checkbox", { name: /This is kind/i }));
}

const sendButton = () => screen.getByRole("button", { name: "Send into the void" });

let consoleError: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  insert.mockReset();
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  consoleError.mockRestore();
});

describe("Write form", () => {
  it("enables the send button only once the note is valid", () => {
    renderWrite();
    expect(sendButton()).toBeDisabled();

    fillValidNote();
    expect(sendButton()).toBeEnabled();
  });

  it("shows a plain error after a failed send and allows a retry", async () => {
    insert
      .mockResolvedValueOnce({ error: { message: "rate limit: at most 10 notes per hour" } })
      .mockResolvedValueOnce({ error: null });

    renderWrite();
    fillValidNote();
    fireEvent.click(sendButton());

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("That's a lot for one hour");
    expect(alert).not.toHaveTextContent("rate limit: at most 10 notes per hour");
    expect(sendButton()).toBeEnabled();

    fireEvent.click(sendButton());

    expect(
      await screen.findByRole("heading", { name: "Sent." }, { timeout: 4000 }),
    ).toBeInTheDocument();
    expect(insert).toHaveBeenCalledTimes(2);
  });

  it("inserts only one note when the button is double-clicked", async () => {
    insert.mockResolvedValue({ error: { message: "network is down" } });

    renderWrite();
    fillValidNote();
    const button = sendButton();

    // Two clicks in the same tick, before React can apply the `disabled` state.
    fireEvent.click(button);
    fireEvent.click(button);

    await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());
    expect(insert).toHaveBeenCalledTimes(1);
  });
});
