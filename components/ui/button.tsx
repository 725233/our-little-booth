import type { ButtonHTMLAttributes } from "react";

type Variant = "primary" | "secondary" | "ghost";
type Size = "md" | "lg";

const base =
  "inline-flex items-center justify-center gap-2 rounded-full font-medium select-none " +
  "transition-[transform,background-color,box-shadow,color] duration-200 ease-out " +
  "active:scale-[0.97] disabled:pointer-events-none disabled:opacity-45";

const variants: Record<Variant, string> = {
  primary:
    "bg-cherry text-paper shadow-[0_10px_24px_-10px_rgb(200_36_59/0.7)] " +
    "hover:bg-cherry-deep hover:-translate-y-0.5 hover:shadow-[0_14px_28px_-10px_rgb(200_36_59/0.75)]",
  secondary:
    "bg-paper text-ink ring-1 ring-ink/10 shadow-soft hover:-translate-y-0.5 hover:ring-cherry/30 hover:text-cherry-deep",
  ghost: "text-ink-soft hover:bg-ink/5 hover:text-ink",
};

const sizes: Record<Size, string> = {
  md: "h-11 px-5 text-sm",
  lg: "h-14 px-8 text-base",
};

export function buttonStyles({
  variant = "primary",
  size = "md",
  className = "",
}: { variant?: Variant; size?: Size; className?: string } = {}): string {
  return `${base} ${variants[variant]} ${sizes[size]} ${className}`;
}

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
}

export function Button({ variant, size, className, type = "button", ...props }: ButtonProps) {
  return <button type={type} className={buttonStyles({ variant, size, className })} {...props} />;
}
