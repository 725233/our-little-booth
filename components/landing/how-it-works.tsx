import { Camera, Link2, Printer } from "lucide-react";

const steps = [
  {
    icon: Link2,
    title: "Invite your person",
    body: "Open a private booth and send them the link. Just the two of you inside.",
    soon: false,
  },
  {
    icon: Camera,
    title: "Pose together",
    body: "A shared five-second countdown, four shots, both of you side by side in every frame.",
    soon: false,
  },
  {
    icon: Printer,
    title: "Print & keep",
    body: "Pick a frame, a filter, a few stickers and a caption, then save your strip as a PNG.",
    soon: false,
  },
];

export function HowItWorks() {
  return (
    <section className="mx-auto w-full max-w-6xl px-6 pb-24" aria-labelledby="how-heading">
      <div className="flex items-end justify-between gap-6 border-t border-dashed border-ink/15 pt-12">
        <h2 id="how-heading" className="font-display text-3xl tracking-tight sm:text-4xl">
          How it <em className="text-cherry">works</em>
        </h2>
        <p className="hidden font-hand text-2xl text-ink-soft sm:block">three little steps</p>
      </div>

      <ol className="mt-10 grid gap-5 md:grid-cols-3">
        {steps.map(({ icon: Icon, title, body, soon }, i) => (
          <li
            key={title}
            className="group relative rounded-3xl bg-paper/80 p-6 shadow-soft ring-1 ring-ink/5 transition-transform duration-300 hover:-translate-y-1"
          >
            <div className="flex items-center justify-between">
              <span className="grid size-11 place-items-center rounded-2xl bg-blush text-cherry transition-transform duration-300 group-hover:rotate-[-6deg]">
                <Icon className="size-5" aria-hidden />
              </span>
              <span className="font-hand text-3xl text-petal">0{i + 1}</span>
            </div>
            <h3 className="mt-5 flex items-center gap-2 text-lg font-semibold">
              {title}
              {soon && (
                <span className="rounded-full bg-cream-deep px-2 py-0.5 text-[10px] font-semibold tracking-wider text-ink-soft uppercase">
                  Soon
                </span>
              )}
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-ink-soft">{body}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}
