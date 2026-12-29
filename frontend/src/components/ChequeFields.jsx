import { useState } from 'react';
import { Field, Segmented } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { BANKS } from '@/lib/bill';
import { problem } from '@/lib/queries';

/** The details of a cheque being taken. `check` gives them as the backend wants them, or says what is missing. */
export const useCheque = () => {
  const [values, setValues] = useState({ chequeNo: '', chequeBank: '', chequeDate: '', party: 'OWN', chequeOwner: '' }); // party OTHER: another person's cheque
  const check = () => {
    const { party, ...cheque } = values;
    checkCheque(cheque);
    if (party === 'OTHER' && !cheque.chequeOwner.trim()) throw problem('Enter whose cheque it is.');
    return { ...cheque, chequeOwner: party === 'OTHER' ? cheque.chequeOwner : '' };
  };
  return { values, set: (update) => setValues({ ...values, ...update }), check };
};

/** Number, bank and date of a cheque. `text` gives the value and onChange of each. */
export const ChequeDetails = ({ text, className = 'grid grid-cols-3 gap-3' }) => (
  <div className={className}>
    <Field label="Cheque number">
      <Input {...text('chequeNo')} inputMode="numeric" maxLength={40} autoComplete="off" />
    </Field>
    <Field label="Bank">
      <Input {...text('chequeBank')} list="banks" maxLength={60} autoComplete="off" />
    </Field>
    <datalist id="banks">
      {BANKS.map((bank) => (
        <option key={bank} value={bank} />
      ))}
    </datalist>
    <Field label="Date on the cheque">
      <Input type="date" {...text('chequeDate')} />
    </Field>
  </div>
);
/** Says what is missing. */
export const checkCheque = ({ chequeNo, chequeBank, chequeDate }) => {
  if (!chequeNo.trim()) throw problem('Enter the cheque number.');
  if (!chequeBank.trim()) throw problem('Enter the bank of the cheque.');
  if (!chequeDate) throw problem('Enter the date on the cheque.');
};

export function ChequeFields({ cheque: { values, set }, disabled }) {
  const text = (name) => ({ value: values[name], onChange: (e) => set({ [name]: e.target.value }), autoComplete: 'off' });
  return (
    <>
      <ChequeDetails text={text} />
      <Segmented
        label="Whose cheque is it?"
        value={values.party}
        disabled={disabled}
        onChange={(party) => set({ party })}
        options={[
          ['OWN', "Customer's own cheque"],
          ['OTHER', "Another person's cheque"],
        ]}
      />
      {values.party === 'OTHER' && (
        <Field label="Name of the cheque owner">
          <Input {...text('chequeOwner')} maxLength={120} autoFocus />
        </Field>
      )}
    </>
  );
}
