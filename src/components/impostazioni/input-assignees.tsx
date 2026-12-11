import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, Plus } from "lucide-react";
import { toast } from "sonner";

import { FormError } from "@/components/account/fields";
import { useI18n } from "@/i18n";
import { supabase } from "@/integrations/supabase/client";
import { errorKey } from "@/lib/errors";
import { assignmentsKey, useAssignments, useOperators, type Operator } from "@/lib/settings-data";
import { cn } from "@/lib/utils";

/**
 * Operators of the organization as switches for one input: assigned or not. The database decides
 * who may change them (owner, admin, regia) and writes every change in the log.
 */
export function InputAssignees({
  orgId,
  inputId,
  inputLabel,
}: {
  orgId: string;
  inputId: string;
  inputLabel: string;
}) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const operators = useOperators(orgId);
  const assignments = useAssignments(orgId);

  const toggle = useMutation({
    mutationFn: async ({ operator, assigned }: { operator: Operator; assigned: boolean }) => {
      const { error } = assigned
        ? await supabase
            .from("input_assignments")
            .delete()
            .eq("org_id", orgId)
            .eq("input_id", inputId)
            .eq("user_id", operator.user_id)
        : await supabase
            .from("input_assignments")
            .insert({ org_id: orgId, input_id: inputId, user_id: operator.user_id });
      if (error) throw error;
    },
    onSuccess: (_data, { operator, assigned }) =>
      toast.success(
        t(assigned ? "assign.removed" : "assign.added", {
          name: operator.name ?? t("members.noName"),
          input: inputLabel,
        }),
      ),
    onError: (error) => toast.error(t(errorKey(error))),
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: assignmentsKey(orgId) }),
        queryClient.invalidateQueries({ queryKey: ["live", orgId, "mine"] }),
      ]),
  });

  if (operators.isPending || assignments.isPending) {
    return <p className="text-sm text-text-muted">{t("common.loading")}</p>;
  }
  if (operators.isError) return <FormError>{t(errorKey(operators.error))}</FormError>;
  if (assignments.isError) return <FormError>{t(errorKey(assignments.error))}</FormError>;
  if (operators.data.length === 0) {
    return <p className="text-sm text-text-muted">{t("assign.none")}</p>;
  }

  const assignedTo = new Set(
    assignments.data.filter((row) => row.input_id === inputId).map((row) => row.user_id),
  );
  return (
    <ul className="flex flex-wrap gap-2">
      {operators.data.map((operator) => {
        const assigned = assignedTo.has(operator.user_id);
        const name = operator.name ?? t("members.noName");
        return (
          <li key={operator.user_id}>
            <button
              type="button"
              aria-pressed={assigned}
              aria-label={t(assigned ? "assign.toggle.on" : "assign.toggle.off", {
                name,
                input: inputLabel,
              })}
              disabled={toggle.isPending}
              onClick={() => toggle.mutate({ operator, assigned })}
              className={cn(
                "focus-ring inline-flex min-h-12 cursor-pointer items-center gap-2 rounded-button border px-3 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-60",
                assigned ? "border-info bg-surface-raised text-text" : "border-line-strong text-text-muted",
              )}
            >
              {assigned ? (
                <Check aria-hidden="true" className="size-4 text-info" />
              ) : (
                <Plus aria-hidden="true" className="size-4" />
              )}
              {name}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
