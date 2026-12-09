import { CanvasImage } from "./canvas-image";

/** A horizontal strip of film showing the four shots as they're taken. */
export function ShotTray({
  shots,
  activeShot,
}: {
  shots: (HTMLCanvasElement | null)[];
  activeShot: number | null;
}) {
  return (
    <div className="relative rounded-xl bg-film px-2 py-4 shadow-polaroid sm:px-3 sm:py-5">
      {/* Sprocket holes, top and bottom */}
      <div
        className="absolute inset-x-3 top-1.5 h-1.5 bg-[radial-gradient(circle,var(--color-cream)_0_45%,transparent_50%)] bg-[length:16px_100%] bg-repeat-x opacity-80"
        aria-hidden
      />
      <div
        className="absolute inset-x-3 bottom-1.5 h-1.5 bg-[radial-gradient(circle,var(--color-cream)_0_45%,transparent_50%)] bg-[length:16px_100%] bg-repeat-x opacity-80"
        aria-hidden
      />

      <ol className="grid grid-cols-4 gap-1.5 sm:gap-2.5" aria-label="Captured shots">
        {shots.map((shot, i) => (
          <li
            key={i}
            className={`relative aspect-[3/2] overflow-hidden rounded-[3px] bg-[#2d2326] transition-shadow duration-300 ${
              activeShot === i ? "ring-2 ring-petal ring-offset-2 ring-offset-film" : ""
            }`}
          >
            {shot ? (
              <CanvasImage
                source={shot}
                width={360}
                label={`Shot ${i + 1}`}
                className="animate-pop h-full w-full object-cover"
              />
            ) : (
              <span className="absolute inset-0 grid place-items-center font-hand text-xl text-paper/35 sm:text-2xl">
                {i + 1}
              </span>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}
