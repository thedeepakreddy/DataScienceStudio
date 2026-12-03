/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

import { useState } from 'react';
import { X } from 'lucide-react';
import { useNewVersion } from '../utils/newVersion';

/** "A new version is ready": shown when the studio was updated while this tab was open. */
export default function NewVersionBanner() {
  const ready = useNewVersion();
  const [hidden, setHidden] = useState(false);
  if (!ready || hidden) return null;
  return (
    <div role="status" data-agent="new-version"
      className="fixed top-4 left-1/2 -translate-x-1/2 z-[70] w-[calc(100%-32px)] sm:w-auto sm:max-w-md rounded-2xl bg-raised shadow-xl pl-4 pr-2 py-2.5 flex items-center gap-3">
      <span className="flex-1 text-sm text-label">The studio was updated. Reload to get the latest version.</span>
      <button type="button" className="btn btn-sm bg-label text-canvas shrink-0" onClick={() => location.reload()}>Reload</button>
      <button type="button" className="btn btn-plain btn-sm shrink-0" aria-label="Later" onClick={() => setHidden(true)}><X className="w-4 h-4" /></button>
    </div>
  );
}
