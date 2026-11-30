import Image from "next/image";

export function DishArtwork({
  emoji,
  tone,
  category,
  compact = false,
  photo,
}: {
  emoji: string;
  tone: string;
  category: string;
  compact?: boolean;
  photo?: string;
}) {
  if (photo) {
    return (
      <div className={`dish-art dish-art--photo dish-art--${tone}`} aria-hidden="true">
        <Image src={photo} alt="" fill sizes="(max-width: 640px) 90vw, 45vw" />
      </div>
    );
  }

  return (
    <div
      className={`dish-art dish-art--${tone}${compact ? " dish-art--compact" : ""}`}
      aria-hidden="true"
    >
      <span className="dish-art__spark dish-art__spark--one">✳</span>
      <span className="dish-art__spark dish-art__spark--two">✦</span>
      <span className="dish-art__category">{category}</span>
      <span className="dish-art__plate"><span>{emoji}</span></span>
      <span className="dish-art__shadow" />
    </div>
  );
}
