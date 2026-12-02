/**
 * @license
 * SPDX-License-Identifier: BUSL-1.1
 */

// "A little about you": shown once after the first sign-in (and from Account → About you).
// Date of birth: only to check the person is old enough; the engine keeps just the year.
// Phone: optional. Both can be skipped with "Not now".
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AlertCircle, Cake, Check, ChevronDown, LogOut, Phone, Search, X } from 'lucide-react';
import { engine, type PersonProfile } from '../../engine/client';
import { ArtPanel, MorphButton } from './SignInScreen';
import type { Mood } from './AuthCharacters';
import { useDark } from '../import/studioGlass';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** Common country codes; the person's own region (from the browser) comes first. */
const COUNTRIES: [string, string][] = [
  ['IN', '+91'], ['US', '+1'], ['GB', '+44'], ['CA', '+1'], ['AU', '+61'], ['DE', '+49'], ['FR', '+33'], ['ES', '+34'], ['IT', '+39'], ['NL', '+31'],
  ['IE', '+353'], ['SE', '+46'], ['CH', '+41'], ['PL', '+48'], ['TR', '+90'], ['AE', '+971'], ['SA', '+966'], ['SG', '+65'], ['JP', '+81'], ['KR', '+82'],
  ['CN', '+86'], ['ID', '+62'], ['PH', '+63'], ['PK', '+92'], ['BD', '+880'], ['NZ', '+64'], ['BR', '+55'], ['MX', '+52'], ['ZA', '+27'], ['NG', '+234'],
];
const flag = (cc: string) => String.fromCodePoint(...[...cc].map(c => 0x1f1a5 + c.charCodeAt(0)));
const myRegion = () => { try { return new Intl.Locale(navigator.language).maximize().region ?? 'US'; } catch { return 'US'; } };

/** The age a date of birth gives today, or null when the date isn't a real one. For the live hint only: the engine checks it again. */
export function ageFrom(day: string, month: string, year: string, today = new Date()): number | null {
  const d = Number(day), m = Number(month), y = Number(year);
  if (!d || !m || year.length !== 4 || !y) return null;
  const date = new Date(y, m - 1, d);
  if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d || date > today) return null;
  return today.getFullYear() - y - ((today.getMonth() < m - 1 || (today.getMonth() === m - 1 && today.getDate() < d)) ? 1 : 0);
}

function Part({ label, children, grow, width }: { label: string; children: React.ReactNode; grow?: boolean; width?: string }) {
  return (
    <label className={`relative block rounded-2xl bg-well focus-within:shadow-[0_0_0_1px_var(--label)] transition-shadow ${grow ? 'flex-1 min-w-0' : `shrink-0 ${width ?? ''}`}`}>
      <span className="pointer-events-none absolute left-4 top-2 text-[11px] font-medium text-label-2">{label}</span>
      {children}
    </label>
  );
}

/** The country code: a button with the flag, and a searchable list of countries. */
function CountryPicker({ value, onChange, options }: { value: string; onChange: (cc: string) => void; options: [string, string][] }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const names = useMemo(() => { try { return new Intl.DisplayNames([navigator.language, 'en'], { type: 'region' }); } catch { return null; } }, []);
  const name = (c: string) => names?.of(c) ?? c;
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    window.addEventListener('pointerdown', away);
    return () => window.removeEventListener('pointerdown', away);
  }, [open]);
  const shown = options.filter(([c, d]) => !q || name(c).toLowerCase().includes(q.toLowerCase()) || d.includes(q.replace(/^\+?/, '+')));
  const dial = options.find(([c]) => c === value)?.[1] ?? '';
  return (
    <div ref={box} className="relative shrink-0" onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); } }}>
      <button type="button" aria-haspopup="listbox" aria-expanded={open} aria-label={`Country code: ${name(value)} ${dial}`} data-agent="about-you-country"
        onClick={() => { setOpen(o => !o); setQ(''); }}
        className="h-[58px] pl-3 pr-2.5 flex items-center gap-2 rounded-l-2xl hover:bg-fill transition-colors">
        <span className="w-8 h-8 rounded-full bg-surface flex items-center justify-center text-[19px] shadow-[0_1px_3px_rgba(0,0,0,0.12)]">{flag(value)}</span>
        <span className="text-[16px] font-medium text-label tabular-nums">{dial}</span>
        <ChevronDown className={`w-4 h-4 text-label-3 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div initial={{ opacity: 0, y: -6, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -6, scale: 0.98 }} transition={{ duration: 0.16 }}
            className="absolute left-0 bottom-[calc(100%+8px)] z-30 w-[280px] rounded-2xl bg-raised p-1.5 shadow-[0_0_0_0.5px_rgba(0,0,0,0.08),0_24px_50px_-12px_rgba(0,0,0,0.35)] dark:shadow-[inset_0_0_0_0.5px_rgba(255,255,255,0.12),0_24px_50px_-12px_rgba(0,0,0,0.8)]">
            <label className="flex items-center gap-2 h-10 px-3 rounded-xl bg-well">
              <Search className="w-4 h-4 text-label-3" />
              <input autoFocus value={q} onChange={e => setQ(e.target.value)} placeholder="Search country or code" aria-label="Search countries"
                className="flex-1 min-w-0 bg-transparent outline-none focus:outline-none focus-visible:outline-none focus-visible:shadow-none text-[14px] text-label placeholder:text-label-3" />
            </label>
            <ul role="listbox" aria-label="Countries" className="mt-1 max-h-[232px] overflow-y-auto">
              {shown.map(([c, d]) => (
                <li key={c}>
                  <button type="button" role="option" aria-selected={c === value} onClick={() => { onChange(c); setOpen(false); }}
                    className={`w-full flex items-center gap-3 h-10 px-2.5 rounded-xl text-left ${c === value ? 'bg-fill' : 'hover:bg-fill'}`}>
                    <span className="text-[19px] w-6 text-center">{flag(c)}</span>
                    <span className="flex-1 min-w-0 truncate text-[14px] text-label">{name(c)}</span>
                    <span className="text-[13px] text-label-2 tabular-nums">{d}</span>
                    {c === value && <Check className="w-4 h-4 text-label" strokeWidth={2.5} />}
                  </button>
                </li>
              ))}
              {!shown.length && <li className="px-3 py-3 text-[13px] text-label-3">No country matches “{q}”.</li>}
            </ul>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

const field = 'w-full h-[58px] bg-transparent rounded-2xl px-4 pt-5 pb-1.5 text-[17px] text-label outline-none';

export default function AboutYouPanel({ profile, onDone, onClose, onSignOut }: {
  profile: PersonProfile | null; onDone: (p: PersonProfile) => void; /** Closes without saving ("Not now" on first sign-in saves a skip instead). */ onClose?: () => void; onSignOut: () => void;
}) {
  const dark = useDark();
  const [mood, setMood] = useState<Mood>('idle');
  const [day, setDay] = useState('');
  const [month, setMonth] = useState('');
  const [year, setYear] = useState('');
  const region = useMemo(myRegion, []);
  const [cc, setCc] = useState(() => (COUNTRIES.find(([c]) => c === region) ?? COUNTRIES[1])[0]);
  const [phone, setPhone] = useState(() => profile?.phone ?? '');
  const [error, setError] = useState<string | null>(null);
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [blocked, setBlocked] = useState(profile?.ageConfirmed === false);
  const monthRef = useRef<HTMLSelectElement>(null);
  const yearRef = useRef<HTMLInputElement>(null);
  const minAge = profile?.minAge ?? 13;

  const age = ageFrom(day, month, year);
  const dobStarted = !!(day || month || year);
  const dobComplete = !!(day && month && year.length === 4);
  const dobProblem = dobComplete && age === null ? 'That date doesn’t exist. Check the day, month and year.'
    : age !== null && age > 120 ? 'That year looks too long ago. Check it.' : null;
  const tooYoung = age !== null && age < minAge;
  const ordered = useMemo(() => [...COUNTRIES.filter(([c]) => c === region), ...COUNTRIES.filter(([c]) => c !== region)], [region]);
  const dial = COUNTRIES.find(([c]) => c === cc)?.[1] ?? '';

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (dobStarted && (!dobComplete || dobProblem)) { setError(dobProblem ?? 'Add the day, month and year, or leave all three empty.'); setMood('error'); return; }
    const body: { birth_date?: string; phone?: string } = {};
    if (dobComplete) body.birth_date = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
    const p = phone.trim();
    if (p || profile?.phone) body.phone = p ? (p.startsWith('+') || p.startsWith('00') ? p : `${dial} ${p.replace(/^0+/, '')}`) : '';
    if (!body.birth_date && body.phone === undefined) { await skip(); return; }
    setError(null); setState('sending'); setMood('busy');
    try {
      const saved = await engine.workspace.saveProfile(body);
      if (saved.ageConfirmed === false) { setState('idle'); setBlocked(true); setMood('error'); return; }
      setState('sent'); setMood('success');
      setTimeout(() => onDone(saved), 1400);
    } catch (err) {
      setState('idle'); setError((err as Error).message); setMood('error');
    }
  };
  const skip = async () => {
    if (profile?.answeredAt && onClose) { onClose(); return; }
    const saved = await engine.workspace.saveProfile({ skipped: true }).catch(() => null);
    if (saved) onDone(saved); else onClose?.();
  };

  return (
    <div className="fixed inset-0 z-[10060] flex items-end sm:items-center justify-center sm:p-6" style={{ colorScheme: dark ? 'dark' : 'light' }}
      onKeyDown={e => { if (e.key === 'Escape' && !blocked) void skip(); }}>
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="absolute inset-0" style={{ background: 'rgba(0,0,0,0.55)', backdropFilter: 'blur(8px)', WebkitBackdropFilter: 'blur(8px)' }} />
      <motion.div role="dialog" aria-modal="true" aria-labelledby="about-title" data-agent="about-you"
        initial={{ opacity: 0, y: 24, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
        className="relative w-full sm:max-w-[880px] max-h-[92vh] overflow-y-auto rounded-t-[28px] sm:rounded-[28px] p-2 grid grid-cols-1 md:grid-cols-[1fr_1fr] gap-2 text-label"
        style={{ background: dark ? '#141416' : '#FCFBF8', boxShadow: dark ? 'inset 0 0 0 0.5px rgba(255,255,255,0.1), 0 40px 80px -30px rgba(0,0,0,0.8)' : '0 0 0 0.5px rgba(0,0,0,0.06), 0 40px 80px -30px rgba(20,10,60,0.45)' }}>
        <ArtPanel mood={mood} mode="signup" progress={year.length / 4}
          title={blocked ? 'See you when you’re older.' : 'Nice to meet you.'}
          sub={blocked ? `The studio is for people ${minAge} and older.` : 'Two quick questions, both optional. Then your team gets to work.'} />

        <div className="relative flex items-center px-5 py-7 sm:px-8 sm:py-9">
          {!blocked && <button type="button" onClick={() => void skip()} aria-label="Not now" className="absolute right-3 top-3 w-8 h-8 rounded-full bg-fill flex items-center justify-center text-label-2 hover:text-label"><X className="w-4 h-4" /></button>}
          <AnimatePresence mode="wait" initial={false}>
            {blocked ? (
              <motion.div key="blocked" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="w-full max-w-[340px] mx-auto space-y-4" role="alert">
                <h1 id="about-title" className="text-[26px] leading-[1.1] font-semibold tracking-[-0.025em]">Sorry, you need to be {minAge} or older</h1>
                <p className="text-[15px] text-label-2 leading-relaxed">You can’t use the studio with this account yet. Nothing from your date of birth was kept except the year.</p>
                <button type="button" onClick={onSignOut} data-agent="about-you-sign-out" className="w-full h-[46px] rounded-[23px] bg-label text-canvas font-semibold text-[15px] flex items-center justify-center gap-2"><LogOut className="w-4 h-4" /> Sign out</button>
              </motion.div>
            ) : (
              <motion.form key="form" onSubmit={save} noValidate className="w-full max-w-[360px] mx-auto" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
                <h1 id="about-title" className="text-[26px] leading-[1.1] font-semibold tracking-[-0.025em]">A little about you</h1>
                <p className="mt-1.5 text-[14px] text-label-2">Both are optional, and you can change them later in Account.</p>

                {/* Date of birth: a card with the date written out as you type it, and the age check. */}
                <div className="mt-6 rounded-[22px] p-1.5 bg-surface shadow-[0_0_0_0.5px_rgba(0,0,0,0.06),0_14px_40px_-24px_rgba(60,40,140,0.45)] dark:shadow-[inset_0_0_0_0.5px_rgba(255,255,255,0.1)]">
                  <div className="relative overflow-hidden rounded-[17px] px-4 py-3.5 text-white"
                    style={{ background: 'radial-gradient(70% 120% at 15% 20%, #7C6CF0 0%, transparent 60%), radial-gradient(60% 120% at 90% 10%, #FF7A9A 0%, transparent 60%), radial-gradient(60% 120% at 70% 100%, #FFB35C 0%, transparent 55%), #3B2F86' }}>
                    <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-white/80"><Cake className="w-4 h-4" /> Date of birth</div>
                    <p className="mt-1.5 text-[22px] font-semibold tracking-[-0.02em] min-h-[30px]" aria-live="polite">
                      {dobStarted ? `${day || 'Day'} ${month ? MONTHS[Number(month) - 1] : 'Month'} ${year || 'Year'}` : 'Only to check your age'}
                    </p>
                    <AnimatePresence>
                      {age !== null && !dobProblem && (
                        <motion.span initial={{ opacity: 0, y: 6, scale: 0.9 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0 }}
                          className="absolute right-3 top-3 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[12px] font-semibold"
                          style={{ background: tooYoung ? 'rgba(255,255,255,0.9)' : 'rgba(255,255,255,0.22)', color: tooYoung ? '#B42318' : '#fff', backdropFilter: 'blur(6px)' }}>
                          {tooYoung ? `Under ${minAge}` : <><Check className="w-3.5 h-3.5" strokeWidth={3} /> {age} years</>}
                        </motion.span>
                      )}
                    </AnimatePresence>
                  </div>
                  <div className="mt-1.5 flex gap-1.5">
                    <Part label="Day" width="w-[76px]">
                      <input inputMode="numeric" autoComplete="bday-day" aria-label="Day" value={day} placeholder="DD" data-agent="about-you-day"
                        onChange={e => { const v = e.target.value.replace(/\D/g, '').slice(0, 2); setDay(v); setError(null); setMood('typing'); if (v.length === 2) monthRef.current?.focus(); }}
                        className={`${field} placeholder:text-label-3`} />
                    </Part>
                    <Part label="Month" grow>
                      <select ref={monthRef} aria-label="Month" autoComplete="bday-month" value={month} data-agent="about-you-month"
                        onChange={e => { setMonth(e.target.value); setError(null); setMood('typing'); if (e.target.value) yearRef.current?.focus(); }}
                        className={`${field} appearance-none cursor-pointer ${month ? '' : 'text-label-3'}`}>
                        <option value="">Month</option>
                        {MONTHS.map((m, i) => <option key={m} value={String(i + 1)}>{m}</option>)}
                      </select>
                    </Part>
                    <Part label="Year" width="w-[100px]">
                      <input ref={yearRef} inputMode="numeric" autoComplete="bday-year" aria-label="Year" value={year} placeholder="YYYY" data-agent="about-you-year"
                        onChange={e => { const v = e.target.value.replace(/\D/g, '').slice(0, 4); setYear(v); setError(null); const a = ageFrom(day, month, v); setMood(v.length === 4 ? (a !== null && a >= minAge ? 'success' : 'error') : 'typing'); }}
                        className={`${field} placeholder:text-label-3`} />
                    </Part>
                  </div>
                </div>
                <p className="mt-2 px-1 text-[12px] text-label-3">Used only to check you’re {minAge} or older. We keep the year, never the full date.</p>

                {/* Phone (optional): a card like the date's, with the number written out and a country picker. */}
                <div className="mt-5 rounded-[22px] p-1.5 bg-surface shadow-[0_0_0_0.5px_rgba(0,0,0,0.06),0_14px_40px_-24px_rgba(20,90,110,0.45)] dark:shadow-[inset_0_0_0_0.5px_rgba(255,255,255,0.1)]">
                  <div className="relative overflow-hidden rounded-[17px] px-4 py-3.5 text-white"
                    style={{ background: 'radial-gradient(70% 120% at 15% 20%, #0A84FF 0%, transparent 60%), radial-gradient(60% 120% at 90% 10%, #5EEAD4 0%, transparent 60%), radial-gradient(60% 120% at 70% 100%, #30D158 0%, transparent 55%), #0B3B5C' }}>
                    <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-white/80"><Phone className="w-4 h-4" /> Phone · optional</div>
                    <p className="mt-1.5 text-[22px] font-semibold tracking-[-0.01em] min-h-[30px] tabular-nums" aria-live="polite">
                      {phone.trim() ? <><span className="text-white/75">{dial}</span> {phone.trim()}</> : <span className="text-white/90">Only for your account</span>}
                    </p>
                    <span className="absolute right-3 top-3 text-[26px] leading-none" style={{ filter: 'drop-shadow(0 2px 6px rgba(0,0,0,0.3))' }}>{flag(cc)}</span>
                  </div>
                  <div className="mt-1.5 flex items-stretch rounded-2xl bg-well focus-within:shadow-[0_0_0_1px_var(--label)] transition-shadow">
                    <CountryPicker value={cc} onChange={setCc} options={ordered} />
                    <span className="w-px my-3 bg-separator" aria-hidden="true" />
                    <label className="relative flex-1 min-w-0">
                      <span className="pointer-events-none absolute left-4 top-2 text-[11px] font-medium text-label-2">Phone number</span>
                      <input type="tel" inputMode="tel" autoComplete="tel-national" value={phone} data-agent="about-you-phone" placeholder="98765 43210"
                        onChange={e => { setPhone(e.target.value.replace(/[^\d\s()+-]/g, '')); setError(null); setMood(e.target.value ? 'typing' : 'watch'); }}
                        className={`${field} tabular-nums placeholder:text-label-3`} />
                    </label>
                  </div>
                </div>
                <p className="mt-2 px-1 text-[12px] text-label-3">Kept in your own workspace and never shared.</p>

                <AnimatePresence initial={false}>
                  {(error || (tooYoung && dobComplete)) && (
                    <motion.p role="alert" initial={{ opacity: 0, height: 0, y: -4 }} animate={{ opacity: 1, height: 'auto', y: 0 }} exit={{ opacity: 0, height: 0 }}
                      className="flex items-start gap-1.5 pt-3 text-[13px] overflow-hidden" style={{ color: 'color-mix(in srgb, var(--red) 85%, var(--label))' }}>
                      <AlertCircle className="w-4 h-4 shrink-0 mt-px" />{error ?? `You need to be ${minAge} or older to use the studio.`}
                    </motion.p>
                  )}
                </AnimatePresence>

                <div className="mt-6"><MorphButton state={state} label="Save" /></div>
                <button type="button" onClick={() => void skip()} className="mt-3 w-full text-center text-[14px] text-label-2 hover:text-label" data-agent="about-you-skip">Not now</button>
              </motion.form>
            )}
          </AnimatePresence>
        </div>
      </motion.div>
    </div>
  );
}
