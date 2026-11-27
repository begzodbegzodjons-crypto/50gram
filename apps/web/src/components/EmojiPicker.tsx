import { useEffect, useRef } from 'react';

const EMOJIS = [
  '😀', '😂', '🥰', '😍', '😎', '🤔',
  '👍', '👏', '🙌', '🙏', '💪', '👀',
  '❤️', '💜', '🔥', '✨', '🎉', '😮',
  '😢', '😡', '🥳', '💯', '🌷', '🚀',
];

interface EmojiPickerProps {
  onSelect: (emoji: string) => void;
  onClose: () => void;
}

export function EmojiPicker({ onSelect, onClose }: EmojiPickerProps) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handle = (event: MouseEvent) => {
      if (!ref.current?.contains(event.target as Node)) onClose();
    };
    document.addEventListener('mousedown', handle);
    return () => document.removeEventListener('mousedown', handle);
  }, [onClose]);

  return (
    <div
      className="popover emoji-grid"
      ref={ref}
      role="menu"
      aria-label="Emoji tanlash"
      onMouseDown={(event) => event.stopPropagation()}
    >
      {EMOJIS.map((emoji) => (
        <button
          key={emoji}
          type="button"
          role="menuitem"
          aria-label={emoji}
          onClick={() => {
            onSelect(emoji);
            onClose();
          }}
        >
          {emoji}
        </button>
      ))}
    </div>
  );
}
