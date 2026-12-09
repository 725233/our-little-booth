/**
 * MediaPipe's WebAssembly runtime writes TensorFlow Lite *informational*
 * lines (e.g. "INFO: Created TensorFlow Lite XNNPACK delegate for CPU.") to
 * stderr, which reaches the page as console.error. They aren't errors, but
 * the Next.js dev overlay counts them as issues. Route only lines that start
 * with "INFO: " to console.debug; every real error still goes to console.error.
 */
const INFO_LINE = /^INFO: /;
let installed = false;

export function quietMediaPipeInfoLogs(): void {
  if (installed || typeof console === "undefined") return;
  installed = true;
  const error = console.error.bind(console);
  console.error = (...args: unknown[]) => {
    if (args.length === 1 && typeof args[0] === "string" && INFO_LINE.test(args[0])) {
      console.debug(args[0]);
      return;
    }
    error(...args);
  };
}
