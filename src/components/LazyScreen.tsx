/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

import React, { Suspense, lazy, useState } from 'react';
import { RotateCw, WifiOff } from 'lucide-react';
import Orb from './Orb';
import { importWithRetry, isChunkLoadError, reloadForUpdate } from '../utils/chunkLoad';
import { serverHasNewBuild } from '../utils/newVersion';
import { reportError } from '../utils/errorReport';

type Loader<C extends React.ComponentType<any>> = () => Promise<{ default: C }>;

/**
 * Catches a screen that fails, so the rest of the studio stays: a file that didn't load gets a
 * plain explanation and Try again (and a reload, once, when a newer studio is live); any other
 * error is sent to the owner's Errors page and gets the same two buttons.
 */
export class ScreenBoundary extends React.Component<{ onRetry: () => void; children: React.ReactNode }, { error: unknown }> {
  state = { error: null as unknown };
  static getDerivedStateFromError(error: unknown) { return { error }; }
  componentDidCatch(error: unknown, info: React.ErrorInfo) {
    if (isChunkLoadError(error)) {
      void serverHasNewBuild().then(isNew => { if (isNew) reloadForUpdate(); });
      return;   // a network or deploy problem, not a bug in the studio
    }
    const e = error instanceof Error ? error : new Error(String(error));
    reportError(`${e.name}: ${e.message}`, `${e.stack ?? ''}${info.componentStack ?? ''}`);
  }
  retry = () => { this.props.onRetry(); this.setState({ error: null }); };
  render() {
    if (this.state.error == null) return this.props.children;
    const missing = isChunkLoadError(this.state.error);
    return (
      <div role="alert" className="mx-auto max-w-md my-16 card p-6 text-center space-y-3">
        <WifiOff className="w-6 h-6 mx-auto text-label-3" aria-hidden="true" />
        <p className="text-[17px] font-semibold text-label">{missing ? 'This part of the studio didn’t load' : 'Something went wrong on this screen'}</p>
        <p className="text-sm text-label-2">
          {missing
            ? 'Your connection may have dropped, or the studio was just updated. Try again, or reload the page to get the latest version. Your workspace is kept in this browser.'
            : 'The problem was sent to the studio’s owner. Try again, or reload the page. Your workspace is kept in this browser.'}
        </p>
        <div className="flex justify-center gap-2 pt-1">
          <button type="button" className="btn btn-sm bg-label text-canvas" onClick={this.retry}><RotateCw className="w-3.5 h-3.5" /> Try again</button>
          <button type="button" className="btn btn-sm btn-plain" onClick={() => location.reload()}>Reload the page</button>
        </div>
      </div>
    );
  }
}

/**
 * A screen that loads on its own, inside its own loading boundary (nothing around it waits or
 * re-runs). Its file is fetched with a few tries; if it still fails, ScreenBoundary explains,
 * and Try again fetches it afresh (React keeps a failed lazy load, so it gets a new one).
 */
export function lazyScreen<C extends React.ComponentType<any>>(load: Loader<C>): React.FC<React.ComponentProps<C>> {
  const make = () => lazy(() => importWithRetry(load)) as unknown as React.ComponentType<React.ComponentProps<C>>;
  const current = { L: make() };
  return function Screen(props: React.ComponentProps<C>) {
    const [, setTries] = useState(0);
    const L = current.L;
    return (
      <ScreenBoundary onRetry={() => { current.L = make(); setTries(t => t + 1); }}>
        <Suspense fallback={<div role="status" className="flex items-center justify-center py-24"><Orb state="weaving" size={64} label="Opening" /></div>}>
          <L {...props} />
        </Suspense>
      </ScreenBoundary>
    );
  };
}
