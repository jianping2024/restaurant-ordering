'use client';

import { useState } from 'react';
import { useDashboardStore } from '@/components/dashboard/DashboardStoreProvider';
import { ActionDialog, useRequest } from '@/components/dashboard/customers/ActionDialog';
import { MemberMoreMenu, type MemberMenuItem } from '@/components/dashboard/customers/MemberMoreMenu';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { Button } from '@/components/ui/Button';
import { DatePicker } from '@/components/ui/DatePicker';
import { Input } from '@/components/ui/Input';
import { PhoneInput } from '@/components/ui/PhoneInput';
import { showToast } from '@/components/ui/Toast';
import { customerApi } from '@/lib/customers/client-api';
import type { CustomerDetail } from '@/lib/customers/customer-rules';
import { MEMBER_OTP_LENGTH, type PhoneCheck } from '@/lib/customers/member-rules';
import { getCustomerMessages } from '@/lib/i18n/customer-messages';
import { fillTemplate } from '@/lib/i18n/fill-template';
import { composeE164Phone, splitE164Phone } from '@/lib/phone-input';
import { reservationGuestLocale } from '@/lib/reservations/reservation-rules';

type Action = 'phone' | 'email' | 'birthday' | 'status';
type DialogProps = {
  customer: CustomerDetail;
  url: string;
  onClose: () => void;
  onDone: () => void;
};

/** Staff actions on one member: phone check / merge, e-mail change, birthday, disable. */
export function MemberActions({
  customer,
  url,
  onChanged,
  onAnonymize,
  variant = 'card',
}: {
  customer: CustomerDetail;
  url: string;
  onChanged: () => Promise<void>;
  /** Optional danger action grouped inside the compact `···` menu. */
  onAnonymize?: () => void;
  variant?: 'card' | 'menu';
}) {
  const { canManageCustomers, canChangeMemberEmail } = useDashboardStore();
  const { lang } = useLanguage();
  const t = getCustomerMessages(lang);
  const [open, setOpen] = useState<Action | null>(null);
  const active = customer.status === 'active';
  const actions: [Action, string, boolean][] = [
    ['phone', t.verifyPhone, canManageCustomers],
    ['email', t.changeEmail, canChangeMemberEmail && active],
    ['birthday', t.changeBirthday, canManageCustomers],
    ['status', active ? t.disable : t.enable, canManageCustomers],
  ];
  const visible = actions.filter(([, , allowed]) => allowed);

  if (visible.length === 0 && !onAnonymize) return null;

  const dialog: DialogProps = {
    customer,
    url,
    onClose: () => setOpen(null),
    onDone: () => {
      setOpen(null);
      showToast(t.done, 'success');
      void onChanged();
    },
  };

  const dialogs = (
    <>
      {open === 'phone' ? <PhoneDialog {...dialog} /> : null}
      {open === 'email' ? <EmailDialog {...dialog} /> : null}
      {open === 'birthday' ? <BirthdayDialog {...dialog} /> : null}
      {open === 'status' ? <StatusDialog {...dialog} /> : null}
    </>
  );

  if (variant === 'menu') {
    const items: MemberMenuItem[] = visible.map(([action, label]) => ({
      id: action,
      label,
      danger: action === 'status' && active,
      onSelect: () => setOpen(action),
    }));
    if (onAnonymize) {
      items.push({
        id: 'anonymize',
        label: t.anonymize,
        danger: true,
        dividerBefore: visible.length > 0,
        onSelect: onAnonymize,
      });
    }
    return (
      <>
        <MemberMoreMenu label={t.moreActions} items={items} />
        {dialogs}
      </>
    );
  }

  return (
    <section
      className="space-y-3 rounded-xl border border-brand-border bg-brand-card p-4"
      data-testid="member-actions"
    >
      <h2 className="text-base font-semibold text-brand-text">{t.memberActions}</h2>
      {customer.phone_has_guest_file ? (
        <p className="text-sm text-brand-text">{t.phoneGuestFile}</p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {visible.map(([action, label]) => (
          <Button
            key={action}
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setOpen(action)}
          >
            {label}
          </Button>
        ))}
      </div>
      {dialogs}
    </section>
  );
}

/** Number → what it would touch → confirm. */
function PhoneDialog({ customer, url, onClose, onDone }: DialogProps) {
  const { lang } = useLanguage();
  const t = getCustomerMessages(lang);
  const request = useRequest();
  const [phone, setPhone] = useState(() => splitE164Phone(customer.phone));
  const [check, setCheck] = useState<PhoneCheck | null>(null);
  const [releaseOpen, setReleaseOpen] = useState(false);

  const submit = async () => {
    const result = await request.run(
      customerApi<PhoneCheck>(`${url}/phone`, {
        method: 'POST',
        body: {
          phone: composeE164Phone(phone.dial, phone.national),
          execute: check !== null,
          release_open: releaseOpen,
        },
      }),
    );
    if (result?.status === 'done') onDone();
    else if (result) setCheck(result);
  };

  const ready = check?.status === 'ready' ? check : null;
  const tooLong = check?.status === 'notes_too_long' ? check : null;

  return (
    <ActionDialog
      title={t.verifyPhoneTitle}
      confirmLabel={tooLong ? null : ready ? t.verifyPhoneConfirm : t.verifyPhoneCheck}
      request={request}
      onClose={onClose}
      onConfirm={() => void submit()}
    >
      <p>{t.verifyPhoneHint}</p>
      <PhoneInput
        dial={phone.dial}
        national={phone.national}
        disabled={check !== null}
        onChange={setPhone}
      />
      {tooLong ? (
        <p className="mesa-text-danger">
          {fillTemplate(t.verifyPhoneTooLong, { name: tooLong.guest.name ?? '—' })}
        </p>
      ) : null}
      {ready?.guest ? (
        <p>{fillTemplate(t.verifyPhoneMerge, { name: ready.guest.name ?? '—' })}</p>
      ) : null}
      {ready?.holder ? (
        <>
          <p>{fillTemplate(t.verifyPhoneTake, { name: ready.holder.name ?? '—' })}</p>
          {ready.holder.open_records > 0 ? (
            <label className="flex items-center gap-2 font-medium">
              <input
                type="checkbox"
                checked={releaseOpen}
                onChange={(event) => setReleaseOpen(event.target.checked)}
              />
              {fillTemplate(t.verifyPhoneRelease, { count: ready.holder.open_records })}
            </label>
          ) : null}
        </>
      ) : null}
      {ready && !ready.guest && !ready.holder ? <p>{t.verifyPhonePlain}</p> : null}
    </ActionDialog>
  );
}

/** New address → code read out by the member (or confirmed by the member with the link). */
function EmailDialog({ url, onClose, onDone }: DialogProps) {
  const { lang } = useLanguage();
  const t = getCustomerMessages(lang);
  const request = useRequest();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState('');

  const submit = async () => {
    const result = await request.run(
      customerApi(`${url}/email`, {
        method: 'POST',
        body: sent ? { email, code } : { email, locale: reservationGuestLocale(lang) },
      }),
    );
    if (!result) return;
    if (sent) onDone();
    else setSent(true);
  };

  return (
    <ActionDialog
      title={t.changeEmail}
      confirmLabel={sent ? t.confirm : t.changeEmailSend}
      request={request}
      onClose={onClose}
      onConfirm={() => void submit()}
    >
      <p>{sent ? fillTemplate(t.changeEmailSent, { email: email.trim() }) : t.changeEmailHint}</p>
      <p className="text-brand-text-muted">{t.changeEmailEffect}</p>
      {sent ? (
        <Input
          label={t.emailCode}
          inputMode="numeric"
          autoComplete="off"
          maxLength={MEMBER_OTP_LENGTH}
          value={code}
          onChange={(event) => setCode(event.target.value)}
        />
      ) : (
        <Input
          label={t.newEmail}
          type="email"
          autoComplete="off"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
      )}
    </ActionDialog>
  );
}

function BirthdayDialog({ customer, url, onClose, onDone }: DialogProps) {
  const { lang } = useLanguage();
  const t = getCustomerMessages(lang);
  const request = useRequest();
  const [birthday, setBirthday] = useState(customer.birthday ?? '');
  const submit = async () => {
    if (await request.run(customerApi(`${url}/member`, { method: 'PATCH', body: { birthday } }))) {
      onDone();
    }
  };
  return (
    <ActionDialog
      title={t.changeBirthday}
      confirmLabel={t.save}
      request={request}
      onClose={onClose}
      onConfirm={() => void submit()}
    >
      <DatePicker
        label={t.birthdayLabel}
        value={birthday}
        locale={reservationGuestLocale(lang)}
        onChange={setBirthday}
      />
    </ActionDialog>
  );
}

function StatusDialog({ customer, url, onClose, onDone }: DialogProps) {
  const { lang } = useLanguage();
  const t = getCustomerMessages(lang);
  const request = useRequest();
  const disabling = customer.status === 'active';
  const submit = async () => {
    const body = { disabled: disabling };
    if (await request.run(customerApi(`${url}/member`, { method: 'PATCH', body }))) onDone();
  };
  return (
    <ActionDialog
      title={disabling ? t.disable : t.enable}
      confirmLabel={disabling ? t.disable : t.enable}
      danger={disabling}
      request={request}
      onClose={onClose}
      onConfirm={() => void submit()}
    >
      <p>
        {fillTemplate(disabling ? t.disableBody : t.enableBody, { name: customer.name ?? '—' })}
      </p>
    </ActionDialog>
  );
}
