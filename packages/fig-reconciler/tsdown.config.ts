import { defineConfig, type UserConfig } from "tsdown";
import shared from "../../tsdown.config.ts";

import { compactFields } from "./private-fields.ts";

export default defineConfig(
  (shared as UserConfig[]).map((config) =>
    config.define?.__FIG_DEV__ === "false"
      ? {
          ...config,
          minify: {
            compress: true,
            mangle: false,
            codegen: { removeWhitespace: false },
          },
          plugins: [compactFields()],
        }
      : config,
  ),
);
