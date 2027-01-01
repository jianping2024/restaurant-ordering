'use client';

import { useState, type FormEvent } from 'react';
import { GUEST_PAGE_SECTION_CLASS } from '@/components/customer/GuestStorePage';
import { MarketingOptIn } from '@/components/member/MarketingOptIn';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { customerApi } from '@/lib/customers/client-api';
import {
  MEMBER_NAME_MAX_LENGTH,
  MEMBER_OTP_LENGTH,
  parseMemberEmail,
  parseMemberName,
  parseMemberOtp,
} from '@/lib/customers/member-rules';
import { fillTemplate } from '@/lib/i18n/fill-template';
import { getMemberMessages, memberErrorText } from '@/lib/i18n/member-messages';
import { reservationGuestLocale } from '@/lib/reservations/reservation-rules';

/**
 * Two steps on one card: details → 6-digit code. 领卡 and 找回 differ only in asking for the name;
 * an address that turns out to be new is asked for it at the code step.
 */
export function MemberJoinForm({
  url,
  source,
  leftNotice,
  onJoined,
}: {
  url: string;
  source: string | null;
  /** Set when this phone just removed its card or reported it lost: the next step is 找回. */
  leftNotice: string | null;
  onJoined: () => Promise<void>;
}) {
  const { lang } = useLanguage();
  const t = getMemberMessages(lang);
  const [mode, setMode] = useState<'join' | 'find'>(leftNotice ? 'find' : 'join');
  const [notice, setNotice] = useState(leftNotice);
  const [step, setStep] = useState<'details' | 'code'>('details');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [optIn, setOptIn] = useState(false);
  const [code, setCode] = useState('');
  const [nameNeeded, setNameNeeded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ field: 'name' | 'email' | 'code' | null; text: string } | null>(
    null,
  );

  const askName = step === 'details' ? mode === 'join' : nameNeeded;
  const fieldError = (field: 'name' | 'email' | 'code') =>
    error?.field === field ? error.text : undefined;
  const body = {
    email,
    name: mode === 'join' || nameNeeded ? name : null,
    marketing_opt_in: optIn,
    locale: reservationGuestLocale(lang),
    source,
  };

  const sendCode = async () => {
    if (askName && !parseMemberName(name)) return setError({ field: 'name', text: t.errors.name });
    if (!parseMemberEmail(email)) {
      return setError({ field: 'email', text: t.errors.invalid_email });
    }
    setBusy(true);
    setError(null);
    const result = await customerApi(`${url}/code`, { method: 'POST', body });
    setBusy(false);
    if (!result.ok) return setError({ field: null, text: memberErrorText(t, result.error) });
    setCode('');
    setNotice(null);
    setStep('code');
  };

  const verify = async () => {
    if (askName && !parseMemberName(name)) return setError({ field: 'name', text: t.errors.name });
    if (!parseMemberOtp(code)) return setError({ field: 'code', text: t.errors.code_invalid });
    setBusy(true);
    setError(null);
    const result = await customerApi(`${url}/verify`, { method: 'POST', body: { ...body, code } });
    if (result.ok) {
      await onJoined();
      setBusy(false);
      return;
    }
    setBusy(false);
    if (result.error === 'profile_required') {
      setNameNeeded(true);
      setError({ field: null, text: t.profileNeeded });
    } else {
      setError({
        field: result.error === 'code_invalid' ? 'code' : null,
        text: memberErrorText(t, result.error),
      });
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void (step === 'details' ? sendCode() : verify());
  };

  const nameField = askName ? (
    <Input
      label={t.name}
      autoComplete="name"
      maxLength={MEMBER_NAME_MAX_LENGTH}
      value={name}
      error={fieldError('name')}
      onChange={(event) => setName(event.target.value)}
    />
  ) : null;

  return (
    <form
      noValidate
      onSubmit={submit}
      className={`${GUEST_PAGE_SECTION_CLASS} space-y-3.5`}
      data-testid={`member-${step}`}
    >
      {notice ? (
        <p role="status" className="text-sm font-medium text-brand-text" data-testid="member-notice">
          {notice}
        </p>
      ) : null}
      <div>
        <h2 className="text-[17px] font-bold tracking-tight text-brand-text">
          {step === 'code' ? t.codeTitle : mode === 'join' ? t.joinTitle : t.findTitle}
        </h2>
        <p className="mt-1 break-words text-sm leading-relaxed text-brand-text-muted">
          {step === 'code'
            ? fillTemplate(t.codeSent, { email: email.trim() })
            : mode === 'join'
              ? t.joinLead
              : t.findLead}
        </p>
      </div>
      {step === 'details' ? (
        <>
          {nameField}
          <Input
            label={t.email}
            type="email"
            autoComplete="email"
            value={email}
            error={fieldError('email')}
            onChange={(event) => setEmail(event.target.value)}
          />
        </>
      ) : (
        <>
          <Input
            label={t.code}
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={MEMBER_OTP_LENGTH}
            className="text-center font-mono tracking-[0.4em]"
            value={code}
            error={fieldError('code')}
            onChange={(event) => setCode(event.target.value)}
          />
          {nameField}
        </>
      )}
      {askName ? <MarketingOptIn checked={optIn} onChange={setOptIn} t={t} /> : null}
      {error && !error.field ? (
        <p role="alert" className="text-sm font-medium mesa-text-danger">
          {error.text}
        </p>
      ) : null}
      <Button type="submit" size="action" className="w-full" loading={busy}>
        {step === 'details' ? t.sendCode : t.confirm}
      </Button>
      {step === 'details' ? (
        <button
          type="button"
          className="w-full py-1 text-center text-sm font-medium text-brand-ink hover:underline"
          onClick={() => {
            setMode(mode === 'join' ? 'find' : 'join');
            setError(null);
          }}
        >
          {mode === 'join' ? t.toFind : t.toJoin}
        </button>
      ) : (
        <div className="flex justify-between text-sm font-medium text-brand-ink">
          <button type="button" className="py-1 hover:underline" onClick={() => void sendCode()}>
            {t.resend}
          </button>
          <button
            type="button"
            className="py-1 hover:underline"
            onClick={() => {
              setStep('details');
              setNameNeeded(false);
              setError(null);
            }}
          >
            {t.changeEmail}
          </button>
        </div>
      )}
      <p className="text-xs leading-relaxed text-brand-text-muted">{t.privacy}</p>
    </form>
  );
}
