'use client';

import { useEffect, useState } from 'react';
import { GUEST_PAGE_SECTION_CLASS } from '@/components/customer/GuestStorePage';
import { MemberCoupons } from '@/components/member/MemberCoupons';
import { MemberLoyalty } from '@/components/member/MemberLoyalty';
import { MarketingOptIn } from '@/components/member/MarketingOptIn';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { Button } from '@/components/ui/Button';
import { DatePicker } from '@/components/ui/DatePicker';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { ModalConfirmActions } from '@/components/ui/ModalConfirmActions';
import { PhoneInput } from '@/components/ui/PhoneInput';
import { showToast } from '@/components/ui/Toast';
import { customerApi } from '@/lib/customers/client-api';
import {
  MEMBER_NAME_MAX_LENGTH,
  parseMemberProfile,
  type MemberCard,
} from '@/lib/customers/member-rules';
import { fillTemplate } from '@/lib/i18n/fill-template';
import { getMemberMessages, memberErrorText } from '@/lib/i18n/member-messages';
import { composeE164Phone, splitE164Phone } from '@/lib/phone-input';
import { generateMemberCardQrDataUrl } from '@/lib/table-menu-qr';

/** The card on this phone: QR + code, own details, remove, report lost. */
export function MemberCardView({
  url,
  member,
  onChanged,
  onLeft,
}: {
  url: string;
  member: MemberCard;
  onChanged: () => Promise<void>;
  /** `notice` stays on the page that replaces the card. */
  onLeft: (notice: string) => void;
}) {
  const { lang } = useLanguage();
  const t = getMemberMessages(lang);
  const [qr, setQr] = useState<string | null>(null);
  const [confirmLost, setConfirmLost] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    void generateMemberCardQrDataUrl(member.pass_token).then((dataUrl) => {
      if (live) setQr(dataUrl);
    });
    return () => {
      live = false;
    };
  }, [member.pass_token]);

  const leave = async (action: 'logout' | 'lost') => {
    setBusy(true);
    const result = await customerApi(`${url}/${action}`, { method: 'POST' });
    setBusy(false);
    if (!result.ok) return showToast(memberErrorText(t, result.error), 'error');
    onLeft(action === 'lost' ? t.lostDone : t.logoutDone);
  };

  return (
    <>
      <section className={`${GUEST_PAGE_SECTION_CLASS} text-center`} data-testid="member-card">
        <h2 className="text-lg font-bold text-brand-text">
          {fillTemplate(t.greeting, { name: member.name })}
        </h2>
        <p className="mt-1 text-sm text-brand-text-muted">{t.cardHint}</p>
        <div className="mx-auto mt-4 aspect-square w-56 overflow-hidden rounded-xl bg-white">
          {qr ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={qr} alt={t.memberCode} className="h-full w-full" />
          ) : null}
        </div>
        <p className="mt-4 text-xs text-brand-text-muted">{t.memberCode}</p>
        <p
          className="font-mono text-2xl font-bold tracking-[0.3em] text-brand-text"
          data-testid="member-code"
        >
          {member.member_code}
        </p>
        {member.apple_wallet_available ? (
          <div className="mt-4">
            <a
              href={`${url}/apple-wallet`}
              data-testid="add-to-apple-wallet"
              className="inline-flex min-h-11 items-center justify-center rounded-xl bg-black px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-neutral-800"
            >
              {t.addToAppleWallet}
            </a>
          </div>
        ) : null}
      </section>
      <MemberLoyalty url={url} />
      <MemberCoupons url={url} />
      <ProfileSection
        key={JSON.stringify(member)}
        url={url}
        member={member}
        onSaved={onChanged}
      />
      <section className={`${GUEST_PAGE_SECTION_CLASS} flex flex-col gap-2`}>
        <Button type="button" variant="ghost" loading={busy} onClick={() => void leave('logout')}>
          {t.logout}
        </Button>
        <Button type="button" variant="ghost" onClick={() => setConfirmLost(true)}>
          {t.lost}
        </Button>
      </section>
      <Modal
        open={confirmLost}
        onClose={() => {
          if (!busy) setConfirmLost(false);
        }}
        title={t.lostTitle}
        footer={
          <ModalConfirmActions
            cancelLabel={t.cancel}
            confirmLabel={t.lostConfirm}
            confirmVariant="danger"
            busy={busy}
            onCancel={() => setConfirmLost(false)}
            onConfirm={() => void leave('lost')}
          />
        }
      >
        <p className="text-sm leading-relaxed text-brand-text">{t.lostBody}</p>
      </Modal>
    </>
  );
}

function ProfileSection({
  url,
  member,
  onSaved,
}: {
  url: string;
  member: MemberCard;
  onSaved: () => Promise<void>;
}) {
  const { lang } = useLanguage();
  const t = getMemberMessages(lang);
  const [name, setName] = useState(member.name);
  const [phone, setPhone] = useState(() => splitE164Phone(member.phone));
  const [birthday, setBirthday] = useState(member.birthday ?? '');
  const [optIn, setOptIn] = useState(member.marketing_opt_in);
  const [error, setError] = useState<'name' | 'phone' | 'birthday' | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    const body = {
      name,
      phone: composeE164Phone(phone.dial, phone.national),
      birthday,
      marketing_opt_in: optIn,
    };
    const parsed = parseMemberProfile(body, new Date().toISOString().slice(0, 10));
    setError(parsed.ok ? null : parsed.field);
    if (!parsed.ok) return;
    setBusy(true);
    const result = await customerApi(url, { method: 'PATCH', body });
    if (result.ok) await onSaved();
    setBusy(false);
    showToast(result.ok ? t.saved : memberErrorText(t, result.error), result.ok ? 'success' : 'error');
  };

  return (
    <section className={`${GUEST_PAGE_SECTION_CLASS} space-y-3.5`} data-testid="member-profile">
      <h2 className="text-[17px] font-bold tracking-tight text-brand-text">{t.details}</h2>
      <Input
        label={t.name}
        autoComplete="name"
        maxLength={MEMBER_NAME_MAX_LENGTH}
        value={name}
        error={error === 'name' ? t.errors.name : undefined}
        onChange={(event) => setName(event.target.value)}
      />
      <Input label={t.email} value={member.email} disabled readOnly />
      <div>
        <label className="text-sm text-brand-text-muted" htmlFor="member-phone">
          {t.phone}
        </label>
        <PhoneInput
          id="member-phone"
          className="mt-1"
          dial={phone.dial}
          national={phone.national}
          disabled={member.phone_verified}
          invalid={error === 'phone'}
          onChange={setPhone}
        />
        <p className={`mt-1 text-xs ${error === 'phone' ? 'mesa-text-danger' : 'text-brand-text-muted'}`}>
          {error === 'phone'
            ? t.errors.phone
            : member.phone_verified
              ? t.phoneVerified
              : t.phoneUnverified}
        </p>
      </div>
      <div>
        <DatePicker
          label={t.birthday}
          value={birthday}
          locale={lang === 'zh' ? 'zh-CN' : lang === 'pt' ? 'pt-PT' : 'en'}
          disabled={member.birthday !== null}
          error={error === 'birthday' ? t.errors.birthday : undefined}
          onChange={setBirthday}
        />
        <p className="mt-1 text-xs text-brand-text-muted">
          {member.birthday ? t.birthdaySet : t.birthdayOnce}
        </p>
      </div>
      <MarketingOptIn checked={optIn} onChange={setOptIn} t={t} />
      <Button type="button" size="action" className="w-full" loading={busy} onClick={() => void save()}>
        {t.save}
      </Button>
    </section>
  );
}
