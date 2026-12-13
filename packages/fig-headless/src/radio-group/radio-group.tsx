import { useControllableValue } from "../internal/controllable-value.ts";
import {
  type FigNode,
  type MixinDescriptor,
  useBeforePaint,
  useId,
  useMemo,
  useStableEvent,
} from "@bgub/fig";
import {
  type ChangeDetails,
  createChangeDetails,
} from "../internal/changes.ts";
import type { Orientation } from "../internal/composite.ts";
import { useRegistrationReconcile } from "../internal/reconcile.ts";
import { assertAccessibleName } from "../internal/diagnostics.ts";
import { createFormReset } from "../internal/form-reset.ts";
import { sameValue } from "../internal/parts.ts";
import { createDomRegistry } from "../internal/registration.ts";
import {
  radioGroupMixin,
  radioMixin,
  type RadioRegistration,
} from "./parts.ts";

declare const __FIG_DEV__: boolean | undefined;

const __DEV__ = typeof __FIG_DEV__ === "boolean" ? __FIG_DEV__ : false;

export type RadioGroupOrientation = Orientation;

export type RadioGroupValueChangeDetails = ChangeDetails;

export type RadioGroupValueChangeHandler<Value = unknown> = (
  value: Value | null,
  details: RadioGroupValueChangeDetails,
  signal: AbortSignal,
) => void;

export interface RadioOptions {
  disabled?: boolean;
}

export interface RadioGroupOptions<Value = unknown> {
  defaultValue?: Value | null;
  /** Disables every radio in the group. */
  disabled?: boolean;
  /** The submitted field name. Generated when absent. */
  name?: string;
  onValueChange?: RadioGroupValueChangeHandler<Value>;
  /** Labels the group's axis. Defaults to `vertical`, the ARIA default. */
  orientation?: RadioGroupOrientation;
  /** Prevents user changes while keeping radios focusable and submitted. */
  readOnly?: boolean;
  /** Requires a choice before the form submits. */
  required?: boolean;
  value?: Value | null;
}

export interface RadioGroupParts<Value = unknown> {
  /** The field name every radio shares. */
  readonly name: string;
  readonly value: Value | null;
  /** Applies to a native `<input type="radio">`. */
  radio(value: Value, options?: RadioOptions): MixinDescriptor;
  root(): MixinDescriptor;
}

export interface RadioGroupProps<
  Value = unknown,
> extends RadioGroupOptions<Value> {
  children: (group: RadioGroupParts<Value>) => FigNode;
}

/**
 * Coordinates one radio group over native radio inputs.
 *
 * Radios sharing a name are already a group to the browser, which owns the
 * single tab stop, arrow movement on either axis, wrapping, skipping disabled
 * radios, Space, form submission, and validity. The widget owns the selected
 * value and reports changes, and adds no keyboard handling of its own.
 */
export function useRadioGroup<Value = unknown>(
  options: RadioGroupOptions<Value> = {},
): RadioGroupParts<Value> {
  const {
    disabled = false,
    orientation = "vertical",
    readOnly = false,
    required = false,
  } = options;
  const requestReconcile = useRegistrationReconcile();
  const selection = useControllableValue<Value | null>({
    value: options.value,
    defaultValue: options.defaultValue ?? null,
    onChange: options.onValueChange,
    equal: sameValue,
    reconcile: requestReconcile,
  });
  const value = selection.value;
  // Registration only: nothing renders from it, so there is nothing to
  // reconcile when a descendant mounts a radio.
  const registry = useMemo(
    () =>
      createDomRegistry<RadioRegistration>({
        container: '[role="radiogroup"]',
        item: 'input[type="radio"]',
        name: "radio group",
      }),
    [],
  );
  if (__DEV__) {
    useBeforePaint(() => {
      const container = registry.containerNode();
      if (container !== null) assertAccessibleName(container, "radio group");
    });
  }

  const formReset = useMemo(() => createFormReset(selection.reset), []);
  const select = useStableEvent(
    (next: unknown, event: Event, trigger: Element) => {
      if (
        event.defaultPrevented ||
        disabled ||
        trigger.matches(":disabled") ||
        readOnly
      ) {
        requestReconcile();
        return;
      }
      selection.request(
        () => next as Value,
        createChangeDetails(event, trigger),
      );
    },
  );

  const id = useId();
  const name = options.name ?? `${id}-radio-group`;
  const state = {
    bindFormReset: formReset.bind,
    disabled,
    name,
    orientation,
    readOnly,
    registry,
    required,
    select,
  };

  return {
    name,
    radio: (radioValue, radioOptions = {}) =>
      radioMixin(state, {
        checked: value !== null && sameValue(radioValue, value),
        disabled: disabled || radioOptions.disabled === true,
        value: radioValue,
      }),
    root: () => radioGroupMixin(state),
    value,
  };
}

/**
 * {@link useRadioGroup} as a component, for a group that is not already a
 * component of its own. Selection re-renders this root rather than the caller.
 */
export function RadioGroup<Value = unknown>(
  props: RadioGroupProps<Value>,
): FigNode {
  return props.children(useRadioGroup(props));
}
