"use client";

/**
 * TASK 4: useComposer — javob (reply) holati va typing throttling yordamchisi.
 * Draft matni Composer komponenti ichida yashaydi (perf: yozish butun daraxtni
 * qayta render qilmaydi). Bu hook faqat ota darajasidagi holatlarni ushlaydi.
 */
import { useCallback, useRef, useState } from "react";
import type { MessageDTO } from "@/lib/types";

export function useComposer(onTypingRequest: (chatId: string) => void) {
  const [replyTo, setReplyTo] = useState<MessageDTO | null>(null);
  const typingSent = useRef(0);

  const onTyping = useCallback(
    (chatId: string) => {
      const now = Date.now();
      if (now - typingSent.current > 2200) {
        typingSent.current = now;
        onTypingRequest(chatId);
      }
    },
    [onTypingRequest],
  );

  return { replyTo, setReplyTo, onTyping };
}
