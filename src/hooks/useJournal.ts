import { useInfiniteQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth-context";

export interface JournalNote {
  id: string;
  body: string;
  tag: string | null;
  delivered_at: string | null;
  opened_at: string | null;
}

/** One page of notes plus whether the server has more beyond it. */
export interface JournalPage {
  notes: JournalNote[];
  hasMore: boolean;
}

/** Matches the default page size in get_my_journal(). */
export const JOURNAL_PAGE_SIZE = 50;

/**
 * Notes received by this user. Backed by the get_my_journal() RPC, which omits
 * author_id so a recipient can never learn who sent a note.
 *
 * Paging uses p_offset (not a growing p_limit) because the RPC clamps p_limit
 * at 100. Each request asks for one extra row to learn whether another page
 * exists, without trusting an exact page-size total.
 *
 * Errors are surfaced through `isError`, so a failed request no longer looks
 * like "your journal is empty".
 */
export function useJournal() {
  const { userId } = useAuth();

  return useInfiniteQuery({
    queryKey: ["journal", userId],
    enabled: Boolean(userId),
    initialPageParam: 0,
    queryFn: async ({ pageParam }): Promise<JournalPage> => {
      const { data, error } = await supabase.rpc("get_my_journal", {
        p_limit: JOURNAL_PAGE_SIZE + 1,
        p_offset: pageParam,
      });

      if (error) {
        throw new Error(error.message);
      }

      const rows = data ?? [];
      return {
        notes: rows.slice(0, JOURNAL_PAGE_SIZE),
        hasMore: rows.length > JOURNAL_PAGE_SIZE,
      };
    },
    getNextPageParam: (lastPage, allPages) =>
      lastPage.hasMore ? allPages.length * JOURNAL_PAGE_SIZE : undefined,
  });
}
