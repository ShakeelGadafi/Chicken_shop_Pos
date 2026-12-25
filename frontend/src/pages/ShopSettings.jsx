import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { FormError } from '@/components/LoginCard';
import { Button } from '@/components/ui/button';
import { Checkbox, Field, Form, NumberInput, Select } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { ListState } from '@/components/ui/table';
import { api } from '@/lib/api';
import { useCheck, useForm, useItems, useSave, useSettings } from '@/lib/queries';
import { settingsForm } from '@/lib/schemas';

const Section = ({ title, children }) => (
  <section className="rounded-lg border border-line p-4">
    <h2 className="mb-3 font-bold">{title}</h2>
    <div className="grid grid-cols-2 gap-3">{children}</div>
  </section>
);

function SettingsForm({ settings, items }) {
  const queryClient = useQueryClient();
  const form = useForm({ ...settings, wholeChickenItemId: String(settings.wholeChickenItemId ?? '') });
  const { values } = form;
  const { check, errors } = useCheck(settingsForm, values);
  const { save, busy, error, setError } = useSave(async () => {
    check();
    const { data } = await api.put('/settings', { ...values, cashDiffLimit: values.cashDiffLimit.replaceAll(',', ''), wholeChickenItemId: Number(values.wholeChickenItemId) || null });
    queryClient.setQueryData(['settings'], data);
    queryClient.invalidateQueries({ queryKey: ['items'] });
    toast.success('Settings saved');
  });
  return (
    <Form onSave={save} setError={setError} className="max-w-3xl space-y-4 p-6">
      <Section title="Shop and receipt">
        <Field label="Shop name" error={errors.shopName}>
          <Input {...form.text('shopName')} maxLength={120} required />
        </Field>
        <Field label="Phone">
          <Input {...form.text('phone')} maxLength={40} />
        </Field>
        <Field label="Address">
          <Input {...form.text('address')} maxLength={200} />
        </Field>
        <Field label="Receipt footer">
          <Input {...form.text('receiptFooter')} maxLength={200} />
        </Field>
        <Checkbox
          {...form.tick('printAfterSale')}
          className="col-span-2"
          label="Print a receipt after every sale"
          hint="The cashier can untick it on the payment screen"
        />
      </Section>
      <Section title="Chicken and cash limits">
        <Field label="Main chicken" hint="Parts are cut from this one. Selling a part reduces its stock" className="col-span-2">
          <Select {...form.text('wholeChickenItemId')}>
            <option value="">Not chosen</option>
            {items
              .filter((i) => i.unit === 'KG' && i.isActive)
              .map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name}
                </option>
              ))}
          </Select>
        </Field>
        <Field label="Normal wastage when weighed (%)" error={errors.normalLossPct}>
          <NumberInput {...form.text('normalLossPct')} required />
        </Field>
        <Field label="Cash difference that needs a reason (Rs.)" error={errors.cashDiffLimit}>
          <NumberInput {...form.text('cashDiffLimit')} required />
        </Field>
        <Field label="Warn above normal by (points)" error={errors.lossWarnPoints}>
          <NumberInput {...form.text('lossWarnPoints')} required />
        </Field>
        <Field label="Ask for the owner PIN above normal by (points)" error={errors.lossPinPoints}>
          <NumberInput {...form.text('lossPinPoints')} required />
        </Field>
      </Section>
      <FormError>{error}</FormError>
      <Button type="submit" size="lg" disabled={busy}>
        Save settings
      </Button>
    </Form>
  );
}

export function ShopSettings() {
  const settings = useSettings();
  const items = useItems();
  return (
    <ListState query={settings.data ? items : settings} isEmpty={false}>
      <SettingsForm settings={settings.data} items={items.data} />
    </ListState>
  );
}
