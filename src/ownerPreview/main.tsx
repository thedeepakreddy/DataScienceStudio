import React from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import OwnerPreview from './OwnerPreview';
const q = new URLSearchParams(location.search);
document.documentElement.dataset.theme = q.get('theme') === 'dark' ? 'dark' : 'light';
createRoot(document.getElementById('root')!).render(<OwnerPreview tab={q.get('tab') ?? 'overview'} drawer={q.get('drawer')} />);
