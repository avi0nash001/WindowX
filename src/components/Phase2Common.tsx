import React, { useState } from 'react';
import { AlertTriangle, Check, Copy, Link2, Radio } from 'lucide-react';
import { getPhase2ScenarioLabel } from '../core/phase2Classifier';
import { Phase2ScenarioType } from '../core/phase2Types';

export function buildSubmitShareUrl(sessionId: string): string {
  if (typeof window === 'undefined') return `/submit?session=${sessionId}`;
  return `${window.location.origin}/submit?session=${encodeURIComponent(sessionId)}`;
}

export function isLocalhostRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  const h = window.location.hostname.toLowerCase();
  return h === 'localhost' || h === '127.0.0.1' || h === '::1';
}

export const LocalhostWarningBanner: React.FC<{ sessionId?: string }> = ({
  sessionId,
}) => {
  const [copied, setCopied] = useState(false);
  if (!isLocalhostRuntime()) return null;

  const shareUrl = sessionId ? buildSubmitShareUrl(sessionId) : null;

  const handleCopy = () => {
    if (!shareUrl || !navigator.clipboard) return;
    void navigator.clipboard.writeText(shareUrl).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    });
  };

  return (
    <div className="rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-3 text-sm text-amber-950">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-start gap-2.5">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
          <div className="min-w-0">
            <p className="font-medium text-amber-950">
              Running on localhost — single-machine preview mode
            </p>
            <p className="mt-0.5 text-xs leading-relaxed text-amber-800">
              Another laptop cannot reach <span className="font-mono">localhost</span>. To pair a
              remote Laptop B sender across two devices, open this server via your LAN IP (for
              example <span className="font-mono">http://192.168.x.x:3000</span>) or a hosted URL.
            </p>
          </div>
        </div>
        {shareUrl && (
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-medium text-amber-900 transition-colors hover:bg-amber-100 whitespace-nowrap"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? 'Copied Link' : 'Copy Sender URL'}
          </button>
        )}
      </div>
    </div>
  );
};

export const SessionPairingBar: React.FC<{
  sessionId: string;
  sessionLabel: string;
  scenario: Phase2ScenarioType;
  wsConnected: boolean;
  onJoinSession?: (code: string) => Promise<void> | void;
}> = ({ sessionId, sessionLabel, scenario, wsConnected, onJoinSession }) => {
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [joinInput, setJoinInput] = useState('');
  const [joining, setJoining] = useState(false);

  const shareUrl = buildSubmitShareUrl(sessionId);

  const copyText = (text: string, which: 'code' | 'link') => {
    if (!navigator.clipboard) return;
    void navigator.clipboard.writeText(text).then(() => {
      if (which === 'code') {
        setCopiedCode(true);
        setTimeout(() => setCopiedCode(false), 1800);
      } else {
        setCopiedLink(true);
        setTimeout(() => setCopiedLink(false), 1800);
      }
    });
  };

  const handleJoinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onJoinSession || !joinInput.trim()) return;
    setJoining(true);
    try {
      await onJoinSession(joinInput.trim().toUpperCase());
      setJoinInput('');
    } finally {
      setJoining(false);
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-4">
          <div>
            <div className="text-xs text-slate-500">Paired Session Code</div>
            <div className="mt-0.5 flex flex-wrap items-center gap-2">
              <span className="font-mono text-base font-semibold tracking-tight text-slate-900 tabular-nums whitespace-nowrap">
                {sessionId}
              </span>
              <span className="text-slate-300" aria-hidden="true">
                ·
              </span>
              <span className="text-sm font-medium text-slate-700">{sessionLabel}</span>
              <span className="text-slate-300" aria-hidden="true">
                ·
              </span>
              <span className="text-xs font-medium text-teal-700">
                {getPhase2ScenarioLabel(scenario)}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <Radio
              className={`h-3.5 w-3.5 ${wsConnected ? 'text-emerald-600' : 'text-amber-600'}`}
            />
            <span className={wsConnected ? 'font-medium text-emerald-700' : 'text-amber-700'}>
              {wsConnected ? 'Live WebSocket Sync' : 'HTTP Sync Active'}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => copyText(sessionId, 'code')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 whitespace-nowrap"
          >
            {copiedCode ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
            {copiedCode ? 'Code Copied' : 'Copy Code'}
          </button>

          <button
            type="button"
            onClick={() => copyText(shareUrl, 'link')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50 px-3 py-1.5 text-xs font-medium text-teal-800 transition-colors hover:bg-teal-100 whitespace-nowrap"
          >
            {copiedLink ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Link2 className="h-3.5 w-3.5" />}
            {copiedLink ? 'Sender Link Copied' : 'Copy Sender Link'}
          </button>

          {onJoinSession && (
            <form onSubmit={handleJoinSubmit} className="flex items-center gap-1.5">
              <label htmlFor="session-join-inline" className="sr-only">
                Join Session Code
              </label>
              <input
                id="session-join-inline"
                type="text"
                value={joinInput}
                onChange={(e) => setJoinInput(e.target.value.toUpperCase())}
                placeholder="Join WW-..."
                className="w-28 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none"
              />
              <button
                type="submit"
                disabled={joining || !joinInput.trim()}
                className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
              >
                {joining ? 'Joining...' : 'Switch'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
