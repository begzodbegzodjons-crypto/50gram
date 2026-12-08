"use client";

/**
 * TASK 4: useChatList — chat ro'yxati, takliflar va storilar holati.
 */
import { useCallback, useState } from "react";
import { api } from "@/lib/client";
import type { ChatDTO, PostDTO, UserLite } from "@/lib/types";
import type { StoryAuthor } from "./shared";

export function useChatList() {
  const [chats, setChats] = useState<ChatDTO[]>([]);
  const [suggestions, setSuggestions] = useState<UserLite[]>([]);
  const [stories, setStories] = useState<StoryAuthor[]>([]);
  const [storyAll, setStoryAll] = useState<PostDTO[]>([]);
  const [loading, setLoading] = useState(true);

  const loadChats = useCallback(async () => {
    try {
      const r = await api<{ chats: ChatDTO[]; suggestions: UserLite[] }>("/api/chats?limit=100");
      setChats(r.chats ?? []);
      setSuggestions(r.suggestions ?? []);
    } catch { /* jim */ }
  }, []);

  const loadStories = useCallback(async () => {
    try {
      const r = await api<{ stories: StoryAuthor[]; all: PostDTO[] }>("/api/feed?kind=story");
      setStories(r.stories ?? []);
      setStoryAll(r.all ?? []);
    } catch { /* jim */ }
  }, []);

  return { chats, setChats, suggestions, stories, storyAll, loading, setLoading, loadChats, loadStories };
}
