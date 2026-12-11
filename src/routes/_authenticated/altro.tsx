import { useMutation, useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowRight,
  BellRing,
  FlaskConical,
  LogOut,
  ScrollText,
  Settings,
  ShieldCheck,
  UsersRound,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useState } from "react";
import type { FormEvent } from "react";
import { toast } from "sonner";

import { useAccess } from "@/components/account/access-context";
import { ActionButton, Panel, TextField } from "@/components/account/fields";
import { LocaleToggle, ThemeToggle } from "@/components/streamplus";
import { useI18n } from "@/i18n";
import { getCatalogAccess } from "@/lib/catalog-access.functions";
import { errorKey } from "@/lib/errors";
import { canAssignInputs, canManageSettings, commandLogScope } from "@/lib/roles";
import { canUseSimulator } from "@/lib/simulator";
import { useSignOut } from "@/lib/session";

export const Route = createFileRoute("/_authenticated/altro")({
  head: () => ({
    meta: [
      { title: "Altro · StreamPlus" },
      {
        name: "description",
        content: "Account, sicurezza, organizzazione e aspetto di StreamPlus.",
      },
      { property: "og:title", content: "Altro · StreamPlus" },
      {
        property: "og:description",
        content: "Account, sicurezza, organizzazione e aspetto di StreamPlus.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: More,
});

const rowClass =
  "focus-ring flex min-h-16 items-center gap-3 rounded-button border border-line-strong px-4 py-2";

function RowBody({ icon: Icon, title, body }: { icon: LucideIcon; title: string; body: string }) {
  return (
    <>
      <Icon aria-hidden="true" className="size-5 shrink-0 text-text-muted" />
      <span className="min-w-0 flex-1">
        <span className="block text-base font-semibold">{title}</span>
        <span className="block text-sm text-text-muted">{body}</span>
      </span>
      <ArrowRight aria-hidden="true" className="size-5 shrink-0" />
    </>
  );
}

function More() {
  const { t } = useI18n();
  const { profile, email, current, saveProfile } = useAccess();
  const signOut = useSignOut();
  const checkAccess = useServerFn(getCatalogAccess);
  const access = useQuery({ queryKey: ["catalog-access"], queryFn: () => checkAccess() });

  const simulator = canUseSimulator({
    isDev: import.meta.env.DEV,
    hostname: window.location.hostname,
    role: current?.role,
  });

  const logScope = commandLogScope(current?.role);

  const [name, setName] = useState(profile?.displayName ?? "");
  const save = useMutation({
    mutationFn: () => saveProfile({ display_name: name.trim() }),
    onSuccess: () => toast.success(t("account.saved")),
    onError: (error) => toast.error(t(errorKey(error))),
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    save.mutate();
  };

  return (
    <div className="mx-auto grid max-w-3xl grid-cols-1 gap-6">
      <h1 className="text-xl font-semibold">{t("nav.more")}</h1>

      <Panel title={t("account.title")} description={email}>
        <form
          onSubmit={submit}
          className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end"
        >
          <TextField
            label={t("account.name")}
            autoComplete="name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={80}
          />
          <ActionButton
            type="submit"
            tone="secondary"
            pending={save.isPending}
            disabled={name.trim() === (profile?.displayName ?? "")}
          >
            {t("account.save")}
          </ActionButton>
        </form>
        <div className="grid grid-cols-1 gap-2">
          <Link to="/altro/sicurezza" className={rowClass}>
            <RowBody icon={ShieldCheck} title={t("more.security")} body={t("more.security.body")} />
          </Link>
          <Link to="/altro/organizzazione" className={rowClass}>
            <RowBody
              icon={UsersRound}
              title={current?.orgName ?? t("more.organization")}
              body={t("more.organization.body")}
            />
          </Link>
          <Link to="/altro/notifiche" className={rowClass}>
            <RowBody icon={BellRing} title={t("push.title")} body={t("more.notifications.body")} />
          </Link>
          {canAssignInputs(current?.role) ? (
            <Link to="/altro/impostazioni" className={rowClass}>
              <RowBody
                icon={Settings}
                title={t("settings.title")}
                body={t(
                  canManageSettings(current?.role)
                    ? "more.settings.body"
                    : "more.settings.body.assign",
                )}
              />
            </Link>
          ) : null}
          {logScope !== "none" ? (
            <Link to="/altro/registro" className={rowClass}>
              <RowBody
                icon={ScrollText}
                title={t("log.title")}
                body={t(logScope === "own" ? "more.log.body.own" : "more.log.body")}
              />
            </Link>
          ) : null}
        </div>
      </Panel>

      <Panel title={t("more.appearance")}>
        <div className="flex flex-wrap gap-3">
          <ThemeToggle />
          <LocaleToggle />
        </div>
      </Panel>

      {access.data?.allowed || simulator ? (
        <Panel title={t("more.tools")}>
          <div className="grid grid-cols-1 gap-2">
            {access.data?.allowed ? (
              <Link
                to="/catalog"
                className="focus-ring inline-flex min-h-12 items-center justify-between gap-3 rounded-button border border-line-strong px-4 text-base font-semibold"
              >
                {t("app.openCatalog")}
                <ArrowRight aria-hidden="true" className="size-5" />
              </Link>
            ) : null}
            {simulator ? (
              <Link to="/altro/simulatore" className={rowClass}>
                <RowBody
                  icon={FlaskConical}
                  title={t("more.simulator")}
                  body={t("more.simulator.body")}
                />
              </Link>
            ) : null}
          </div>
        </Panel>
      ) : null}

      <ActionButton tone="secondary" onClick={() => void signOut()} className="justify-self-start">
        <LogOut aria-hidden="true" className="size-5" />
        {t("account.signOut")}
      </ActionButton>
    </div>
  );
}
