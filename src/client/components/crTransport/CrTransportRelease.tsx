import { Fragment, useState, useEffect, useMemo, useRef } from "react";
import { AlertTriangle, Check, CheckCircle2, Loader2, PackageCheck, PlayCircle, RotateCcw, Search, Unlock, XCircle } from "lucide-react";
import { UIModal } from "../common/UIModal";
import {
  fetchReleaseCandidates,
  testRunRelease,
  startReleaseOperation,
  fetchReleaseOperation,
  isReleaseOperationTerminal,
  type ReleaseCandidateRow,
  type ReleaseOperation,
  type ReleaseResult,
  type ReleaseTaskResult
} from "../../api/transportReleaseApi";
import { fetchSapSystems, type SapSystemRow } from "../../api";
import { transportSystemOptionLabel } from "./transportTarget";
import { transportObjectLabel } from "../../../shared/transportObjectLabels";
import { isReleaseCrIncomplete } from "./crTransportProgress";
import { changeObjectKey, ObjectChangeButton, ObjectChangeReview, useObjectChangeReview } from "./ObjectChangeReview";

const TARGET_SYSTEM_STORAGE_KEY = "cr_release_target_system";
const RELEASE_OPERATION_POLL_MS = 2000;

export function nextReleaseRefreshToken(current: number, view: string, syncSucceeded: boolean) {
  return view === "cr-transport-release" && syncSucceeded ? current + 1 : current;
}

function statusBadge(status: string) {
  switch (status) {
    case "PASS":
      return { label: "Pass", cls: "cr-release-badge-pass", icon: <Check size={13} /> };
    case "RELEASED":
      return { label: "Released", cls: "cr-release-badge-pass", icon: <CheckCircle2 size={13} /> };
    case "WARNING":
      return { label: "Warning", cls: "cr-release-badge-warn", icon: <AlertTriangle size={13} /> };
    case "ERROR":
      return { label: "Error", cls: "cr-release-badge-error", icon: <XCircle size={13} /> };
    case "SKIPPED":
      return { label: "Skipped", cls: "cr-release-badge-skip", icon: <RotateCcw size={13} /> };
    default:
      return { label: status || "Unknown", cls: "cr-release-badge-skip", icon: null };
  }
}

interface CrTransportReleaseProps {
  targetSystem?: string;
  onTargetSystemChange?: (val: string) => void;
  availableSystems?: SapSystemRow[];
  refreshToken?: number;
  onIncompleteChange?: (incomplete: boolean) => void;
}

export function CrTransportRelease({
  targetSystem: externalTargetSystem,
  onTargetSystemChange,
  availableSystems: externalAvailableSystems,
  refreshToken = 0,
  onIncompleteChange
}: CrTransportReleaseProps) {
  const [internalTargetSystem, setInternalTargetSystem] = useState<string>(() => {
    try { return localStorage.getItem(TARGET_SYSTEM_STORAGE_KEY) || "DEV_AIX"; } catch { return "DEV_AIX"; }
  });
  const targetSystem = externalTargetSystem ?? internalTargetSystem;

  const [fetchedSystems, setFetchedSystems] = useState<SapSystemRow[]>([]);
  const availableSystems = externalAvailableSystems ?? fetchedSystems;

  const systemOptions = useMemo(() => {
    if (availableSystems && availableSystems.length > 0) {
      return availableSystems.map((sys) => ({
        code: sys.code,
        label: transportSystemOptionLabel(sys.code, sys.description)
      }));
    }
    return [
      { code: "DEV_AIX", label: transportSystemOptionLabel("DEV_AIX", "Development AIX") },
      { code: "DEV_NC", label: transportSystemOptionLabel("DEV_NC", "Sandbox New Company") }
    ];
  }, [availableSystems]);

  const [candidates, setCandidates] = useState<ReleaseCandidateRow[]>([]);
  const [selectedTrkorr, setSelectedTrkorr] = useState<string>("");
  const [searchFilter, setSearchFilter] = useState("");
  const [busy, setBusy] = useState<"candidates" | "test-run" | "release" | "">("");
  const [error, setError] = useState("");
  const [releaseError, setReleaseError] = useState("");
  const [testRunResult, setTestRunResult] = useState<ReleaseResult | null>(null);
  const [releaseResult, setReleaseResult] = useState<ReleaseResult | null>(null);
  const [releaseOperation, setReleaseOperation] = useState<ReleaseOperation | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const candidateRequestRef = useRef(0);
  const releasePollGenerationRef = useRef(0);

  useEffect(() => {
    onIncompleteChange?.(isReleaseCrIncomplete({
      selectedTrkorr,
      releaseSucceeded: Boolean(releaseResult?.ok)
    }));
  }, [onIncompleteChange, releaseResult?.ok, selectedTrkorr]);

  useEffect(() => {
    if (externalAvailableSystems) return;
    fetchSapSystems()
      .then((res) => {
        if (res.rows && res.rows.length > 0) {
          const active = res.rows.filter((s: SapSystemRow) => s.is_active);
          setFetchedSystems(active.length > 0 ? active : res.rows);
        }
      })
      .catch(() => {});
  }, [externalAvailableSystems]);

  useEffect(() => {
    const delay = searchFilter.trim() ? 300 : 0;
    const timeout = window.setTimeout(() => {
      void loadCandidates(searchFilter);
    }, delay);
    return () => window.clearTimeout(timeout);
  }, [targetSystem, refreshToken, searchFilter]);

  async function loadCandidates(query = searchFilter, preserveReleaseOutcome = false) {
    const requestId = ++candidateRequestRef.current;
    setBusy("candidates");
    setError("");
    if (!preserveReleaseOutcome) setReleaseError("");
    setCandidates([]);
    setSelectedTrkorr("");
    setTestRunResult(null);
    if (!preserveReleaseOutcome) setReleaseResult(null);
    if (!preserveReleaseOutcome) setReleaseOperation(null);
    try {
      const result = await fetchReleaseCandidates(targetSystem, 50, query);
      if (requestId !== candidateRequestRef.current) return;
      setCandidates(result.rows);
    } catch (e) {
      if (requestId !== candidateRequestRef.current) return;
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (requestId === candidateRequestRef.current) setBusy("");
    }
  }

  async function handleTestRun() {
    if (!selectedTrkorr) return;
    setBusy("test-run");
    setError("");
    setReleaseError("");
    setTestRunResult(null);
    setReleaseResult(null);
    setReleaseOperation(null);
    try {
      const result = await testRunRelease(selectedTrkorr, targetSystem);
      setTestRunResult(result);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy("");
    }
  }

  async function handleRelease() {
    if (!selectedTrkorr) return;
    const generation = ++releasePollGenerationRef.current;
    setBusy("release");
    setError("");
    setReleaseError("");
    try {
      let operation = await startReleaseOperation(selectedTrkorr, targetSystem);
      setReleaseOperation(operation);
      while (!isReleaseOperationTerminal(operation.status)) {
        await waitForReleasePoll();
        if (generation !== releasePollGenerationRef.current) return;
        operation = await fetchReleaseOperation(operation.id);
        setReleaseOperation(operation);
      }

      if (operation.status === "succeeded" && operation.result?.ok) {
        setReleaseResult(operation.result);
        setConfirmOpen(false);
        if (operation.syncStatus === "queued" || operation.syncStatus === "running") {
          void monitorBackgroundSync(operation, generation);
        } else {
          void loadCandidates(searchFilter, true);
        }
      } else {
        if (operation.result) setReleaseResult(operation.result);
        setReleaseError(operation.status === "timed_out"
          ? "Release confirmation timed out. Check SAP transport status."
          : operation.message || operation.result?.message || "SAP did not confirm the release.");
      }
    } catch (e) {
      setReleaseError(e instanceof Error ? e.message : String(e));
    } finally {
      if (generation === releasePollGenerationRef.current) setBusy("");
    }
  }

  async function monitorBackgroundSync(initial: ReleaseOperation, generation: number) {
    let operation = initial;
    while (operation.syncStatus === "queued" || operation.syncStatus === "running") {
      await waitForReleasePoll();
      if (generation !== releasePollGenerationRef.current) return;
      try {
        operation = await fetchReleaseOperation(operation.id);
        setReleaseOperation(operation);
      } catch {
        return;
      }
    }
    if (operation.syncStatus === "succeeded" && generation === releasePollGenerationRef.current) {
      void loadCandidates(searchFilter, true);
    }
  }

  function handleTargetSystemChange(val: string) {
    releasePollGenerationRef.current += 1;
    setReleaseOperation(null);
    if (onTargetSystemChange) {
      onTargetSystemChange(val);
    } else {
      setInternalTargetSystem(val);
      try { localStorage.setItem(TARGET_SYSTEM_STORAGE_KEY, val); } catch {}
    }
  }

  const selectedCandidate = candidates.find((c) => c.trkorr === selectedTrkorr);
  const selectedTargetLabel = systemOptions.find((option) => option.code === targetSystem)?.label
    || transportSystemOptionLabel(targetSystem);
  const canTestRun = !!selectedTrkorr && !busy && !releaseResult?.ok;
  const canRelease = !!testRunResult?.ok && !testRunResult.hasErrors && !busy && !releaseResult?.ok;

  return (
    <div className="cr-release-workspace">
      {/* Step 1: Select CR */}
      <section className="card cr-release-card">
        <div className="cr-release-section-heading">
          <div><span className="cr-release-step">1</span><h3>Select Transport Request</h3><p>Select an outstanding parent request from the synchronized SAP data.</p></div>
        </div>

        <div className="cr-release-search">
          <Search size={17} />
          <input
            type="text"
            placeholder="Filter by TR number, description, or owner..."
            value={searchFilter}
            onChange={(e) => setSearchFilter(e.target.value)}
            disabled={!!busy}
          />
        </div>

        {busy === "candidates" ? (
          <div className="cr-release-empty"><Loader2 className="spin" size={18} /> Loading candidates...</div>
        ) : candidates.length === 0 ? (
          <div className="cr-release-empty">{searchFilter.trim()
            ? "No transport requests match the current filter."
            : "No outstanding parent transport requests found for this target. Make sure the data has been synchronized from SAP."}</div>
        ) : (
          <div className="cr-release-table-wrap">
            <table className="cr-release-table">
              <thead>
                <tr>
                  <th>TR Number</th>
                  <th>Description</th>
                  <th>Owner</th>
                  <th className="center">Tasks</th>
                </tr>
              </thead>
              <tbody>
                {candidates.map((row) => (
                  <tr
                    key={row.trkorr}
                    className={selectedTrkorr === row.trkorr ? "selected" : ""}
                    onClick={() => { releasePollGenerationRef.current += 1; setSelectedTrkorr(row.trkorr); setTestRunResult(null); setReleaseResult(null); setReleaseOperation(null); setError(""); setReleaseError(""); }}
                  >
                    <td className="monospace">{row.trkorr}</td>
                    <td>{row.description || "-"}</td>
                    <td>{row.owner || "-"}</td>
                    <td className="center">{row.taskCount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Step 2: Test Run & Release */}
      <section className="card cr-release-card">
        <div className="cr-release-section-heading">
          <div><span className="cr-release-step">2</span><h3>Test Run & Release</h3><p>Run a pre-check, then confirm release. Children are released first, then the parent.</p></div>
        </div>

        {selectedCandidate ? (
          <div className="cr-release-selected">
            <div className="cr-release-selected-info">
              <strong>{selectedCandidate.trkorr}</strong>
              <span>{selectedCandidate.description}</span>
              <small>Owner: {selectedCandidate.owner} &middot; Tasks: {selectedCandidate.taskCount}</small>
            </div>
            <div className="cr-release-buttons">
              <button className="secondary" onClick={handleTestRun} disabled={!canTestRun}>
                {busy === "test-run" ? <Loader2 className="spin" size={15} /> : <PlayCircle size={15} />} Test Run
              </button>
              <button className="primary" onClick={() => setConfirmOpen(true)} disabled={!canRelease}>
                {busy === "release" ? <Loader2 className="spin" size={15} /> : <Unlock size={15} />} {busy === "release" ? "Release in progress" : "Release"}
              </button>
            </div>
          </div>
        ) : (
          <div className="cr-release-empty">Select a parent transport request to view its child tasks and run the pre-check before release.</div>
        )}

        <ReleaseOperationStatus
          isReleasing={busy === "release"}
          result={releaseResult}
          error={releaseError}
          operation={releaseOperation}
        />

        {error && (
          <div className="cr-release-error"><XCircle size={15} /> {error}</div>
        )}

        {testRunResult && !releaseResult && <ResultsPanel title="Test Run Result" result={testRunResult} />}
        {releaseResult && <ResultsPanel title="Release Result" result={releaseResult} />}
      </section>

      <ReleaseConfirmationDialog
        isOpen={confirmOpen}
        busy={busy === "release"}
        candidate={selectedCandidate}
        targetLabel={selectedTargetLabel}
        error={confirmOpen ? releaseError : ""}
        onClose={() => setConfirmOpen(false)}
        onConfirm={handleRelease}
      />
    </div>
  );
}

type ReleaseConfirmationDialogProps = {
  isOpen: boolean;
  busy: boolean;
  candidate?: ReleaseCandidateRow;
  targetLabel: string;
  error?: string;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
};

export function ReleaseConfirmationDialog({
  isOpen,
  busy,
  candidate,
  targetLabel,
  error = "",
  onClose,
  onConfirm
}: ReleaseConfirmationDialogProps) {
  return (
    <UIModal
      isOpen={isOpen}
      onClose={() => !busy && onClose()}
      title="Release SAP transport request?"
      subtitle="Child tasks are released first, followed by the parent. This action cannot be undone."
      type="warning"
      confirmText="Release Request"
      confirmLoading={busy}
      confirmDisabled={!candidate}
      onConfirm={onConfirm}
    >
      <div className="cr-confirm-summary">
        <div><span>Request</span><strong>{candidate?.trkorr || "-"}</strong></div>
        <div><span>Child Tasks</span><strong>{candidate?.taskCount ?? 0} child task{candidate?.taskCount === 1 ? "" : "s"}</strong></div>
        <div><span>Target</span><strong>{targetLabel}</strong></div>
      </div>
      {error ? <div className="cr-confirm-error"><AlertTriangle size={16} /> {error}</div> : null}
    </UIModal>
  );
}

export function ReleaseResultsPanel({ title, result, compact = false }: { title: string; result: ReleaseResult; compact?: boolean }) {
  const isTestRun = result.mode === "TEST_RUN";
  const changeReview = useObjectChangeReview(result, isTestRun);
  const cls = result.ok ? "cr-release-result-ok" : "cr-release-result-error";
  const Icon = result.ok ? CheckCircle2 : XCircle;
  const orderedTasks = [...result.tasks].sort((left, right) => {
    const leftIsParent = left.trkorr === result.trkorr;
    const rightIsParent = right.trkorr === result.trkorr;
    if (leftIsParent !== rightIsParent) return leftIsParent ? -1 : 1;
    return left.sequence - right.sequence;
  });

  return (
    <div className={`cr-release-result ${cls}${compact ? " cr-release-result-compact" : ""}`}>
      <div className="cr-release-result-header">
        <Icon size={16} /> <span>{title}</span> <small>{result.message}</small>
      </div>
      <div className="cr-release-result-table-wrap">
        <table className="cr-release-table">
        <thead>
          <tr>
            <th className="center">#</th>
            <th>TR Number</th>
            <th>Description</th>
            <th className="center">Status</th>
            <th>Message</th>
            {isTestRun && <th>Changes</th>}
          </tr>
        </thead>
        <tbody>
          {orderedTasks.map((task, i) => {
            const badge = statusBadge(task.status);
            return (
              <Fragment key={`${task.trkorr}-${i}`}>
                <tr className="cr-release-task-row">
                  <td className="center muted">{i + 1}</td>
                  <td className="monospace">{task.trkorr}</td>
                  <td>{task.description || "-"}</td>
                  <td className="center"><span className={`cr-release-badge ${badge.cls}`}>{badge.icon} {badge.label}</span></td>
                  <td className="muted">{task.message}</td>
                  {isTestRun && <td>—</td>}
                </tr>
                {(task.objects || []).map((object, objectIndex) => {
                  const objectBadge = statusBadge(object.status);
                  return (
                    <tr className={`cr-release-object-row${changeReview.selectedKey === changeObjectKey(object) ? " cr-release-object-selected" : ""}`} key={`${task.trkorr}-${object.pgmid}-${object.objectType}-${object.objectName}-${objectIndex}`}>
                      <td className="center muted"><PackageCheck size={14} /></td>
                      <td><span className="cr-release-object-type">{object.objectType || "Object"}</span></td>
                      <td>
                        <strong className="cr-release-object-name">{object.objectName || "-"}</strong>
                        <small>{object.pgmid || "-"} · {transportObjectLabel(object.pgmid, object.objectType)} · {object.statusSource === "SAP" ? "Validated by SAP" : "Inherited from task"}</small>
                      </td>
                      <td className="center"><span className={`cr-release-badge ${objectBadge.cls}`}>{objectBadge.icon} {objectBadge.label}</span></td>
                      <td className="muted">{object.message}</td>
                      {isTestRun && <td><ObjectChangeButton object={object} review={changeReview.reviews[changeObjectKey(object)]} selected={changeReview.selectedKey === changeObjectKey(object)} onClick={() => changeReview.select(object)} /></td>}
                    </tr>
                  );
                })}
                {(task.objects || []).length === 0 ? (
                  <tr className="cr-release-object-row cr-release-object-empty">
                    <td />
                    <td colSpan={isTestRun ? 5 : 4}>No synchronized objects found for this request.</td>
                  </tr>
                ) : null}
              </Fragment>
            );
          })}
        </tbody>
        </table>
      </div>
      {isTestRun && changeReview.selected && <ObjectChangeReview object={changeReview.selected} review={changeReview.review} baseline={changeReview.baseline} onBaselineChange={changeReview.setBaseline} onClose={changeReview.close} onRetry={changeReview.retry} />}
    </div>
  );
}

const ResultsPanel = ReleaseResultsPanel;

export function ReleaseOperationStatus({
  isReleasing,
  result,
  error = "",
  operation = null
}: {
  isReleasing: boolean;
  result: (Pick<ReleaseResult, "ok" | "message" | "syncQueued">) | null;
  error?: string;
  operation?: Pick<ReleaseOperation, "status" | "phase" | "message" | "syncStatus" | "syncMessage"> | null;
}) {
  if (isReleasing) {
    const phaseMessage = operation?.phase === "releasing_children"
      ? "Releasing child tasks and waiting for SAP confirmation."
      : operation?.phase === "releasing_parent"
        ? "Releasing the parent request and waiting for SAP confirmation."
        : operation?.phase === "verifying"
          ? "Verifying the final release status in SAP."
          : "Waiting for SAP to confirm the child tasks and parent request.";
    return (
      <div className="cr-release-operation cr-release-operation-progress" role="status">
        <Loader2 className="spin" size={16} />
        <div><strong>Release in progress</strong><span>{phaseMessage}</span></div>
      </div>
    );
  }
  if (operation?.status === "timed_out") {
    return (
      <div className="cr-release-operation cr-release-operation-failed" role="alert">
        <XCircle size={16} />
        <div><strong>Release confirmation timed out</strong><span>Check the transport status in SAP before trying again.</span></div>
      </div>
    );
  }
  if (result?.ok) {
    const syncMessage = operation?.syncStatus === "queued" || operation?.syncStatus === "running"
      ? "CR data synchronization is running in the background."
      : operation?.syncStatus === "failed"
        ? `SAP confirmed the release, but CR data synchronization failed${operation.syncMessage ? `: ${operation.syncMessage}` : "."}`
        : result.syncQueued
          ? "CR sync has been queued."
          : "SAP confirmed the request as released.";
    return (
      <div className="cr-release-operation cr-release-operation-success" role="status">
        <CheckCircle2 size={16} />
        <div><strong>Released successfully</strong><span>{syncMessage}</span></div>
      </div>
    );
  }
  if (error || result?.ok === false) {
    return (
      <div className="cr-release-operation cr-release-operation-failed" role="alert">
        <XCircle size={16} />
        <div><strong>Release failed</strong><span>{error || result?.message || "SAP did not confirm the release."}</span></div>
      </div>
    );
  }
  return null;
}

function waitForReleasePoll() {
  return new Promise<void>((resolve) => window.setTimeout(resolve, RELEASE_OPERATION_POLL_MS));
}
