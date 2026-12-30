import { useState } from 'react';
import { Field, Segmented } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { BANKS } from '@/lib/bill';

/** The details of a cheque being taken. `details` gives them as the backend wants them, after the form was checked. */
export const useCheque = () => {
  const [values, setValues] = useState({ chequeNo: '', chequeBank: '', chequeDate: '', party: 'OWN', chequeOwner: '' }); // party OTHER: another person's cheque
  const details = () => {
    const { party, ...cheque } = values;
    return { ...cheque, chequeOwner: party === 'OTHER' ? cheque.chequeOwner : '' };
  };
  return { values, set: (update) => setValues({ ...values, ...update }), details };
};

/** Number, bank and date of a cheque. `text` gives the value and onChange of each, `errors` comes from useCheck. */
export const ChequeDetails = ({ text, errors, className = 'grid grid-cols-3 gap-3' }) => (
  <div className={className}>
    <Field label="Cheque number" error={errors.chequeNo}>
      <Input {...text('chequeNo')} inputMode="numeric" maxLength={40} autoComplete="off" required />
    </Field>
    <Field label="Bank" error={errors.chequeBank}>
      <Input {...text('chequeBank')} list="banks" maxLength={60} autoComplete="off" required />
    </Field>
    <datalist id="banks">
      {BANKS.map((bank) => (
        <option key={bank} value={bank} />
      ))}
    </datalist>
    <Field label="Date on the cheque" error={errors.chequeDate}>
      <Input type="date" {...text('chequeDate')} required />
    </Field>
  </div>
);

export function ChequeFields({ cheque: { values, set }, errors, disabled }) {
  const text = (name) => ({ value: values[name], onChange: (e) => set({ [name]: e.target.value }), autoComplete: 'off' });
  return (
    <>
      <ChequeDetails text={text} errors={errors} />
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
        <Field label="Name of the cheque owner" error={errors.chequeOwner}>
          <Input {...text('chequeOwner')} maxLength={120} autoFocus required />
        </Field>
      )}
    </>
  );
}
