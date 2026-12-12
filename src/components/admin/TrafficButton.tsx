import { useEffect, useState } from "react";
import { Button, Checkbox, Dialog, Flex, IconButton, Select, Text, TextField } from "@radix-ui/themes";
import { Gauge } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import type { NodeDetail } from "@/contexts/NodeDetailsContext";
import { cyclePayload, modes, trafficRequest, type CycleForm, type Ledger, type Mode } from "@/lib/traffic";
import { formatBytes, stringToBytes } from "@/utils/unitHelper";

type Target = Pick<NodeDetail, "uuid" | "name">;

export default function TrafficButton({ nodes, batch = false }: { nodes: Target[]; batch?: boolean }) {
  const { t } = useTranslation();
  const [targets, setTargets] = useState<Target[]>([]);
  const [busy, setBusy] = useState(false);
  const title = t("traffic.title");
  return (
    <Dialog.Root open={targets.length > 0} onOpenChange={(open) => {
      if (!busy) setTargets(open ? nodes.map(({ uuid, name }) => ({ uuid, name })) : []);
    }}>
      <Dialog.Trigger>
        {batch ? (
          <Button variant="soft"><Gauge size={16} />{t("traffic.batch", { count: nodes.length })}</Button>
        ) : (
          <IconButton variant="ghost" title={title} aria-label={title}><Gauge size={18} /></IconButton>
        )}
      </Dialog.Trigger>
      {targets.length > 0 && (
        <Dialog.Content maxWidth="490px">
          <Dialog.Title>{batch ? t("traffic.batch", { count: targets.length }) : title}</Dialog.Title>
          <Dialog.Description size="2" color="gray" style={{ overflowWrap: "anywhere", maxHeight: 88, overflowY: "auto" }}>
            {targets.map((node) => node.name || node.uuid).join(" · ")}
          </Dialog.Description>
          <TrafficEditor targets={targets} batch={batch} busy={busy} setBusy={setBusy} close={() => setTargets([])} />
        </Dialog.Content>
      )}
    </Dialog.Root>
  );
}

const initial: CycleForm = {
  mode: "monthly", day: "1", zone: "Asia/Shanghai", interval: "30", anchor: "", preserve: true,
};

function TrafficEditor({ targets, batch, busy, setBusy, close }: {
  targets: Target[];
  batch: boolean;
  busy: boolean;
  setBusy: (value: boolean) => void;
  close: () => void;
}) {
  const { t } = useTranslation();
  const uuid = targets[0].uuid;
  const [ledger, setLedger] = useState<Ledger>();
  const [form, setForm] = useState(initial);
  const [reload, setReload] = useState(0);
  const [error, setError] = useState("");
  const [total, setTotal] = useState("");
  const [pending, setPending] = useState(targets);
  const patch = (fields: Partial<CycleForm>) => setForm((prev) => ({ ...prev, ...fields }));

  useEffect(() => {
    if (batch) return;
    const controller = new AbortController();
    trafficRequest(uuid, "", undefined, controller.signal).then((data) => {
      if (controller.signal.aborted || !data) return;
      setLedger(data);
      setForm({
        mode: data.mode, day: String(data.reset_day), interval: String(data.interval_days),
        anchor: data.anchor_date ?? "", zone: data.timezone || (data.mode === "agent" ? initial.zone : ""),
        preserve: data.mode === "agent",
      });
    }).catch((err) => {
      if (!controller.signal.aborted) setError(String(err));
    });
    return () => controller.abort();
  }, [uuid, batch, reload]);

  function refresh() {
    setError("");
    setLedger(undefined);
    setTotal("");
    setReload((prev) => prev + 1);
  }

  async function run(operation: "config" | "reset" | "calibrate", body: object) {
    if (busy || (!ledger && !batch)) return;
    if (operation === "reset" && !window.confirm(t("traffic.confirmReset"))) return;
    if (operation === "calibrate" && !window.confirm(t("traffic.confirmCalibrate", { total }))) return;
    if (operation === "config" && ledger?.mode !== "agent" && form.mode === "agent" &&
        !window.confirm(t("traffic.agentWarning"))) return;
    if (batch && !window.confirm(t("traffic.confirmBatch", { count: pending.length, day: form.day }))) return;
    setBusy(true);
    setError("");
    const failed: Target[] = [];
    const errors: string[] = [];
    try {
      for (const target of pending) {
        try {
          await trafficRequest(target.uuid, operation, body);
        } catch (err) {
          failed.push(target);
          errors.push(`${target.name || target.uuid} · ${String(err)}`);
        }
      }
      if (failed.length) {
        setPending(failed);
        setError(errors.join("\n"));
      } else {
        toast.success(t("traffic.saved"));
        if (batch) close();
        else refresh();
      }
    } finally {
      setBusy(false);
    }
  }

  const payload = cyclePayload(form);
  const bytes = /^\s*[.0-9]/.test(total) ? stringToBytes(total) : null;
  const switching = batch || (ledger?.mode === "agent" && form.mode !== "agent");
  const serverManaged = ledger && ledger.mode !== "agent";
  return (
    <Flex direction="column" gap="3" mt="4">
      {error && <Text color="red" size="2" role="alert" style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{error}</Text>}
      {!batch && !ledger ? (
        error ? <Button onClick={refresh}>{t("traffic.retry")}</Button> : <Text role="status">{t("traffic.loading")}</Text>
      ) : (
        <>
          {ledger && (
            <Flex direction="column" gap="1" className="rounded-lg p-3" style={{ background: "var(--accent-3)" }}>
              <Text size="2" weight="medium">{t("traffic.usage")} · ↑ {formatBytes(ledger.effective_up)} · ↓ {formatBytes(ledger.effective_down)}</Text>
              {ledger.cycle_end_at && (
                <Text size="2">{t("traffic.next")} · {new Date(ledger.cycle_end_at).toLocaleString(undefined, { timeZoneName: "short" })}</Text>
              )}
            </Flex>
          )}
          <fieldset disabled={busy} className="flex min-w-0 flex-col gap-3">
            {!batch && (
              <Flex direction="column" gap="1">
                <Text size="2" weight="medium">{t("traffic.mode")}</Text>
                <Select.Root disabled={busy} value={form.mode} onValueChange={(value) => patch({ mode: value as Mode })}>
                  <Select.Trigger aria-label={t("traffic.mode")} />
                  <Select.Content>
                    {modes.map((mode) => <Select.Item key={mode} value={mode}>{t("traffic." + mode)}</Select.Item>)}
                  </Select.Content>
                </Select.Root>
              </Flex>
            )}
            {form.mode === "agent" && <Text size="2" color="gray">{t("traffic.agentHint")}</Text>}
            {form.mode === "monthly" && (
              <Flex direction="column" gap="1">
                <Text as="label" size="2" weight="medium">
                  {t("traffic.day")}
                  <TextField.Root mt="1" type="number" min="1" max="31" value={form.day} onChange={(e) => patch({ day: e.target.value })} />
                </Text>
                <Text size="1" color="gray">{t("traffic.shortMonth")}</Text>
              </Flex>
            )}
            {form.mode === "fixed_days" && (
              <Flex gap="2" wrap="wrap">
                <Text as="label" size="2">{t("traffic.interval")}
                  <TextField.Root type="number" min="1" max="36500" value={form.interval} onChange={(e) => patch({ interval: e.target.value })} />
                </Text>
                <Text as="label" size="2">{t("traffic.anchor")}
                  <TextField.Root type="date" value={form.anchor} onChange={(e) => patch({ anchor: e.target.value })} />
                </Text>
              </Flex>
            )}
            {(form.mode === "monthly" || form.mode === "fixed_days") && (
              <Text as="label" size="2" weight="medium">
                {t("traffic.zone")}
                <TextField.Root mt="1" placeholder={t("traffic.inherit")} value={form.zone} onChange={(e) => patch({ zone: e.target.value })} />
              </Text>
            )}
            {switching && (
              <Flex direction="column" gap="1">
                <Text as="label" size="2">
                  <Checkbox disabled={busy} checked={form.preserve} onCheckedChange={(value) => patch({ preserve: value === true })} /> {t("traffic.preserve")}
                </Text>
                <Text size="1" color="gray">{t("traffic.preserveHint")}</Text>
              </Flex>
            )}
            {!payload && <Text color="red" size="2">{t("traffic.invalid")}</Text>}
            <Flex gap="2" justify="end" wrap="wrap">
              <Dialog.Close><Button variant="soft" color="gray">{t("traffic.close")}</Button></Dialog.Close>
              <Button disabled={busy || !payload || (!batch && form.mode === "agent" && ledger?.mode === "agent")}
                onClick={() => payload && run("config", payload)}>
                {busy ? t("traffic.saving") : batch ? t("traffic.apply", { count: pending.length }) : t("traffic.save")}
              </Button>
            </Flex>
          </fieldset>
          {serverManaged && (
            <details className="border-t pt-3" style={{ borderColor: "var(--gray-5)" }}>
              <summary className="cursor-pointer text-sm">{t("traffic.tools")}</summary>
              <Flex direction="column" gap="2" mt="3">
                <Text size="1" color="gray">{t("traffic.toolsHint")}</Text>
                <TextField.Root disabled={busy} aria-label={t("traffic.target")} placeholder={t("traffic.target")}
                  value={total} onChange={(e) => setTotal(e.target.value)} />
                <Flex justify="between" gap="2" wrap="wrap">
                  <Button color="red" variant="soft" disabled={busy} onClick={() => run("reset", {})}>{t("traffic.reset")}</Button>
                  <Button variant="soft" disabled={busy || !Number.isSafeInteger(bytes)}
                    onClick={() => run("calibrate", { target_total: bytes, suppress_alert: true })}>{t("traffic.calibrate")}</Button>
                </Flex>
              </Flex>
            </details>
          )}
        </>
      )}
    </Flex>
  );
}
