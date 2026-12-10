export function Avatar({
  emoji,
  color,
  size = 48,
  online = false,
  live = false,
  imageUrl,
  label,
  className = "",
  rounded,
}: {
  emoji: string;
  color: string;
  size?: number;
  online?: boolean;
  live?: boolean;
  imageUrl?: string | null;
  label?: string;
  className?: string;
  rounded?: number;
}) {
  return (
    <span
      className={`avatar ${className}`}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.44) }}
      aria-label={label}
      role="img"
    >
      <span
        className="avatar-core"
        style={{
          background: `linear-gradient(145deg, ${color}, color-mix(in srgb, ${color} 68%, #000))`,
          borderRadius: rounded ? `${rounded}%` : undefined,
        }}
      >
        {imageUrl ? <img src={imageUrl} alt={label ?? ""} loading="lazy" /> : <span>{emoji}</span>}
      </span>
      {live ? <span className="status-dot live" /> : online ? <span className="status-dot" /> : null}
    </span>
  );
}

export function AvatarStack({
  people,
  size = 30,
}: {
  people: Array<{ emoji: string; avatarColor: string; name: string }>;
  size?: number;
}) {
  return (
    <div className="flex items-center">
      {people.slice(0, 4).map((person, index) => (
        <span
          key={`${person.name}-${index}`}
          style={{ marginLeft: index === 0 ? 0 : -Math.round(size * 0.32), zIndex: 10 - index }}
        >
          <Avatar emoji={person.emoji} color={person.avatarColor} size={size} label={person.name} />
        </span>
      ))}
    </div>
  );
}
