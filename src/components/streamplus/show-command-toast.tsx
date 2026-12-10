import { toast } from "sonner";

import { CommandToast, type CommandToastProps } from "./command-toast";

/**
 * Shows or updates the toast for one command. Pass the same `id` to move it from
 * pending to its outcome. Pending stays until updated; outcomes close on their own.
 */
export function showCommandToast(
  props: Omit<CommandToastProps, "onDismiss" | "className">,
  id?: string | number,
): string | number {
  return toast.custom(
    (toastId) => <CommandToast {...props} onDismiss={() => toast.dismiss(toastId)} />,
    {
      ...(id === undefined ? {} : { id }),
      duration: props.state === "pending" ? Infinity : props.state === "success" ? 4000 : 8000,
    },
  );
}
