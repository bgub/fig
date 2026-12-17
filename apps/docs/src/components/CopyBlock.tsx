import { useCopy } from "../useCopy.ts";
import {
  CopyIcon,
  CheckIcon,
} from "../../../demo-shadcn/src/components/icons.tsx";

export function CopyBlock({
  text,
  label,
  wrap = false,
}: {
  text: string;
  label: string;
  wrap?: boolean;
}) {
  const { status, mix } = useCopy(text);
  return (
    <div class="cn-code relative mb-4 text-[#362532]">
      <pre
        class={
          "m-0 max-h-[65vh] overflow-auto rounded-xl border border-line bg-[#faf8f9] py-4 pr-14 pl-4.5 text-[14px]/[1.65] [tab-size:2] max-tablet:text-[13px] " +
          (wrap ? "whitespace-pre-wrap wrap-anywhere" : "")
        }
      >
        <code>{text}</code>
      </pre>
      <button
        class="absolute top-[9px] right-[9px] flex items-center rounded-lg border border-line bg-paper p-[9px] text-[13px] hover:bg-tint hover:text-plum [&_svg]:size-[17px]"
        aria-label={"Copy " + label}
        title={"Copy " + label}
        mix={mix}
      >
        {status === "copied" ? <CheckIcon /> : <CopyIcon />}
        <span class="not-empty:ml-[7px]" aria-live="polite">
          {status === "copied" && "Copied"}
          {status === "failed" && "Select text to copy"}
        </span>
      </button>
    </div>
  );
}
