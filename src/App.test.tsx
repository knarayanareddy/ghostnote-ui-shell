import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import App from "@/App";
import { queryClient } from "@/lib/queryClient";

/**
 * App-level integration tests.
 *
 * These mirror the assertions in e2e/smoke.spec.ts one-for-one, but run in
 * jsdom so CI can prove the queries (roles, labels, headings) still resolve
 * against the real components without downloading a browser. The Playwright
 * suite remains the end-to-end check.
 */

const rpc = vi.fn();
const signInAnonymously = vi.fn();
const insert = vi.fn();
const authListeners: Array<(event: string, session: unknown) => void> = [];

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getSession: vi.fn(async () => ({ data: { session: null }, error: null })),
      signInAnonymously: (...args: unknown[]) => signInAnonymously(...args),
      onAuthStateChange: vi.fn((callback: (event: string, session: unknown) => void) => {
        authListeners.push(callback);
        return { data: { subscription: { unsubscribe: vi.fn() } } };
      }),
    },
    rpc: (...args: unknown[]) => rpc(...args),
    from: vi.fn(() => ({ insert: (...args: unknown[]) => insert(...args) })),
  },
}));

const goTo = (path: string) => {
  window.history.pushState({}, "", path);
  return render(<App />);
};

beforeEach(() => {
  queryClient.clear();
  // Production keeps one retry for transient failures; tests shouldn't wait
  // for the backoff to observe the error state.
  queryClient.setDefaultOptions({ queries: { retry: false } });
  rpc.mockReset();
  insert.mockReset();
  signInAnonymously.mockReset();
  authListeners.length = 0;
  signInAnonymously.mockResolvedValue({
    data: { user: { id: "user-1" }, session: { user: { id: "user-1" } } },
    error: null,
  });
  rpc.mockResolvedValue({ data: [], error: null });
  insert.mockResolvedValue({ error: null });
});

describe("home", () => {
  it("renders the hero and the two primary actions", async () => {
    goTo("/");

    expect(
      await screen.findByRole("heading", { name: "Kindling", level: 1 }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Write a note" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Check my inbox" })).toBeInTheDocument();
  });
});

describe("anonymous session gate", () => {
  it("resolves the session before rendering the journal", async () => {
    rpc.mockImplementation(async (fn: string) =>
      fn === "get_my_journal" || fn === "get_my_stats" ? { data: [], error: null } : { data: [], error: null },
    );

    goTo("/journal");

    // The gate must reach a real screen — never sit on the loader.
    expect(await screen.findByRole("heading", { name: "Ghost Journal" })).toBeInTheDocument();
    expect(screen.queryByText("Waking the ghosts…")).not.toBeInTheDocument();
    expect(signInAnonymously).toHaveBeenCalledTimes(1);
  });

  it("offers a way to end the anonymous session on a shared device", async () => {
    goTo("/");

    fireEvent.click(await screen.findByRole("button", { name: "Forget this device" }));

    expect(
      await screen.findByRole("heading", { name: "Forget this device?" }),
    ).toBeInTheDocument();
    expect(screen.getByText(/already sent or received are not deleted/i)).toBeInTheDocument();
  });

  it("explains an un-migrated database instead of showing a raw error", async () => {
    rpc.mockImplementation(async (fn: string) =>
      fn === "get_my_journal"
        ? {
            data: null,
            error: {
              code: "PGRST202",
              message:
                "Could not find the function public.get_my_journal in the schema cache",
            },
          }
        : { data: [], error: null },
    );

    goTo("/journal");

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("The database hasn't been migrated yet");
    expect(alert).toHaveTextContent("npm run db:push");
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  it("recovers with a fresh anonymous session when the current session signs out", async () => {
    goTo("/journal");

    expect(await screen.findByRole("heading", { name: "Ghost Journal" })).toBeInTheDocument();
    expect(signInAnonymously).toHaveBeenCalledTimes(1);

    // Simulate supabase-js reporting that the session was cleared while the
    // app was open (expired, revoked, signed out elsewhere).
    const listener = authListeners[authListeners.length - 1];
    expect(listener).toBeTypeOf("function");
    await act(async () => {
      listener?.("SIGNED_OUT", null);
    });

    // The provider must mint a new anonymous identity instead of leaving every
    // query disabled — the journal must never sit on its loader forever.
    await waitFor(() => expect(signInAnonymously).toHaveBeenCalledTimes(2));
    expect(await screen.findByRole("heading", { name: "Ghost Journal" })).toBeInTheDocument();
    expect(screen.queryByText("Loading your journal…")).not.toBeInTheDocument();
    expect(screen.queryByText("Waking the ghosts…")).not.toBeInTheDocument();
  });

  it("still surfaces a generic failure with a retry", async () => {
    rpc.mockImplementation(async (fn: string) =>
      fn === "get_my_journal"
        ? { data: null, error: { message: "kaboom" } }
        : { data: [], error: null },
    );

    goTo("/journal");

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Something went wrong");
    expect(alert).toHaveTextContent("kaboom");
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  it("surfaces a retry path when anonymous sign-in fails", async () => {
    signInAnonymously.mockResolvedValue({
      data: { user: null, session: null },
      error: { message: "Anonymous sign-ins are disabled" },
    });

    goTo("/journal");

    expect(await screen.findByText("Can't reach the ghosts")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });
});

describe("write", () => {
  it("enforces the minimum length", async () => {
    goTo("/write");

    const textarea = await screen.findByLabelText("Your note");
    fireEvent.change(textarea, { target: { value: "too short" } });

    expect(screen.getByRole("button", { name: "Send into the void" })).toBeDisabled();
    expect(screen.getByText(/more characters needed/)).toBeInTheDocument();
  });

  it("blocks unkind wording before it is sent", async () => {
    goTo("/write");

    fireEvent.change(await screen.findByLabelText("Your note"), {
      target: { value: "you are a total b4stard and I mean it" },
    });
    fireEvent.click(screen.getByRole("checkbox", { name: /This is kind/i }));

    expect(screen.getByRole("alert")).toHaveTextContent("Keep it kind");
    expect(screen.getByRole("button", { name: "Send into the void" })).toBeDisabled();
  });

  it("sends a kind note and confirms it drifted away", async () => {
    goTo("/write");

    fireEvent.change(await screen.findByLabelText("Your note"), {
      target: {
        value: "Whatever you are carrying today, you are carrying it well.",
      },
    });
    fireEvent.click(screen.getByRole("checkbox", { name: /This is kind/i }));
    fireEvent.click(screen.getByRole("button", { name: "Send into the void" }));

    // The success screen appears after the 1.2s drift animation.
    expect(
      await screen.findByRole("heading", { name: "Sent." }, { timeout: 4000 }),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByText("You won't know who. That's the point.")).toBeInTheDocument();
    });
    expect(insert).toHaveBeenCalledWith({
      author_id: "user-1",
      body: "Whatever you are carrying today, you are carrying it well.",
      tag: null,
    });
  });
});

describe("routing", () => {
  it("renders the 404 page for unknown routes", async () => {
    goTo("/does-not-exist");

    expect(await screen.findByRole("heading", { name: "404" })).toBeInTheDocument();
  });
});
