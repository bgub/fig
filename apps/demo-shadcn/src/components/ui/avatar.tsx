import {
  createContext,
  type FigNode,
  readContext,
  useBeforePaint,
  useStableEvent,
  useState,
} from "@bgub/fig";
import { type HostIntrinsicElements, on } from "@bgub/fig-dom";
import { cn, type ElementProps } from "../../lib/utils.ts";

type ImageStatus = "loading" | "loaded" | "error";

interface AvatarContextValue {
  /** Load status of the image `src` it was reported for. */
  image: { src: string; status: ImageStatus } | null;
  report: (src: string, status: ImageStatus) => void;
  /** The `src` the AvatarImage currently renders, if any. */
  src: string | null;
  setSrc: (src: string | null) => void;
}

const AvatarContext = createContext<AvatarContextValue | null>(null);

export interface AvatarProps extends ElementProps<"span"> {
  size?: "default" | "sm" | "lg";
}

const SIZE_CLASSES = {
  default: "size-8",
  lg: "size-10",
  sm: "size-6",
} as const;

export function Avatar({
  size = "default",
  class: className,
  children,
  ...props
}: AvatarProps): FigNode {
  const [image, setImage] = useState<AvatarContextValue["image"]>(null);
  const [src, setSrc] = useState<string | null>(null);
  const report = useStableEvent((reported: string, status: ImageStatus) => {
    setImage((prev) =>
      prev?.src === reported && prev.status === status
        ? prev
        : { src: reported, status },
    );
  });

  return (
    <AvatarContext value={{ image, report, setSrc, src }}>
      <span
        class={cn(
          "relative flex shrink-0 overflow-hidden rounded-full select-none",
          SIZE_CLASSES[size],
          className,
        )}
        data-size={size}
        data-slot="avatar"
        {...props}
      >
        {children}
      </span>
    </AvatarContext>
  );
}

function statusFor(
  ctx: AvatarContextValue | null,
  src: string | null,
): ImageStatus | "none" {
  if (!src) return "none";
  // Status is keyed by `src`: a new URL starts loading again, so a failure
  // for an old URL never hides a valid new one.
  return ctx?.image?.src === src ? ctx.image.status : "loading";
}

export function AvatarImage({
  class: className,
  src,
  mix,
  ...props
}: HostIntrinsicElements["img"]): FigNode {
  const ctx = readContext(AvatarContext);
  const url = typeof src === "string" && src !== "" ? src : null;
  const status = statusFor(ctx, url);

  useBeforePaint(() => {
    ctx?.setSrc(url);
    return undefined;
  }, [url]);
  useBeforePaint((signal) => {
    signal.addEventListener("abort", () => ctx?.setSrc(null), { once: true });
    return undefined;
  }, []);

  if (url === null || status === "error") return null;

  return (
    <img
      class={cn(
        "absolute inset-0 aspect-square size-full object-cover",
        status !== "loaded" && "opacity-0",
        className,
      )}
      data-slot="avatar-image"
      mix={[
        on("load", () => ctx?.report(url, "loaded")),
        on("error", () => ctx?.report(url, "error")),
        mix,
      ]}
      src={url}
      {...props}
    />
  );
}

export function AvatarFallback({
  class: className,
  ...props
}: HostIntrinsicElements["span"]): FigNode {
  const ctx = readContext(AvatarContext);
  // Shown until the current image has loaded (no src, loading, or failed).
  if (statusFor(ctx, ctx?.src ?? null) === "loaded") return null;

  return (
    <span
      class={cn(
        "bg-muted text-muted-foreground flex size-full items-center justify-center rounded-full text-xs font-medium",
        className,
      )}
      data-slot="avatar-fallback"
      {...props}
    />
  );
}

export function AvatarGroup({
  class: className,
  ...props
}: HostIntrinsicElements["div"]): FigNode {
  return (
    <div
      class={cn(
        "flex -space-x-2 *:data-[slot=avatar]:ring-2 *:data-[slot=avatar]:ring-background",
        className,
      )}
      data-slot="avatar-group"
      {...props}
    />
  );
}
