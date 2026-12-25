import { useQuery } from '@tanstack/react-query';
import { ImageUp, QrCode } from 'lucide-react';
import { toDataURL } from 'qrcode';
import { useEffect, useState } from 'react';
import { shrinkPhoto } from '@/components/ItemPhoto';
import { FormError } from '@/components/LoginCard';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { api } from '@/lib/api';
import { problem, useSave } from '@/lib/queries';
import { cn, errorMessage, purchaseNo } from '@/lib/utils';

const toDataUrl = (blob) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });

// `photo` is the data URL that TakePhoto gave.
const toBytes = (photo) => Uint8Array.from(atob(photo.split(',')[1]), (c) => c.charCodeAt(0));
const JPEG = { headers: { 'Content-Type': 'image/jpeg' } };
export const sendBillPhoto = (deliveryId, photo) => api.put(`/deliveries/${deliveryId}/photo`, toBytes(photo), JPEG);
/** What the AI reads on the bill. It takes a few seconds, and saves nothing. */
export const askAiToRead = async (photo) => (await api.post('/deliveries/read-photo', toBytes(photo), JPEG)).data;

export const readBillPhoto = async (deliveryId) => toDataUrl((await api.get(`/deliveries/${deliveryId}/photo`, { responseType: 'blob' })).data);

/** Shows a QR code, and gives onPhoto the photo taken with the phone that scanned it. */
function ScanWithPhone({ onPhoto }) {
  const [code, setCode] = useState(null); // { picture, sameWifi }
  const [error, setError] = useState('');
  const [round, setRound] = useState(0);

  useEffect(() => {
    let closed = false;
    const wait = async () => {
      const { data } = await api.post('/deliveries/phone-photo');
      const picture = await toDataURL(data.url, { width: 480, margin: 1 });
      if (!closed) setCode({ picture, sameWifi: data.url.startsWith('http:') });
      while (!closed) {
        await new Promise((resolve) => setTimeout(resolve, 2000));
        if (closed) return;
        const res = await api.get(`/deliveries/phone-photo/${data.code}`, { responseType: 'blob' }).catch((err) => {
          if (err.response) throw problem('This code has ended. Make a new one.');
        }); // no answer: ask again
        if (res?.status === 200 && !closed) return onPhoto(res.data);
      }
    };
    wait().catch((err) => closed || setError(err.userMessage ?? errorMessage(err)));
    return () => {
      closed = true;
    };
  }, [round]);

  if (error) {
    return (
      <div className="space-y-3">
        <FormError>{error}</FormError>
        <Button
          variant="outline"
          size="lg"
          className="w-full"
          onClick={() => {
            setError('');
            setCode(null);
            setRound(round + 1);
          }}
        >
          Make a new code
        </Button>
      </div>
    );
  }
  return (
    <div className="flex items-center gap-5 rounded-lg border border-line p-4">
      {code ? <img src={code.picture} alt="QR code for the phone" className="size-60 shrink-0" /> : <div className="size-60 shrink-0 rounded-md bg-sunken" />}
      <div className="space-y-3" role="status">
        <p className="font-semibold">Scan this with the phone's camera, then take the photo.</p>
        <p className="text-[13px] text-muted">It comes here by itself. The code works for 10 minutes.</p>
        {code?.sameWifi && <p className="text-[13px] text-muted">The phone must be on the same Wi-Fi as this computer.</p>}
      </div>
    </div>
  );
}

/** A picture file, or a photo taken with a phone. Gives onPhoto a small JPEG as a data URL. */
export function TakePhoto({ onPhoto, onClose }) {
  const [scanning, setScanning] = useState(false);
  const { save, busy, error, setError } = useSave(async (picture, fromPhone) => {
    let photo;
    try {
      photo = await toDataUrl(fromPhone ? picture : await shrinkPhoto(picture, 1800, 0.7)); // small to send, and the smallest print is still readable
    } catch {
      throw problem('This photo could not be read. Try again.');
    }
    await onPhoto(photo);
  });
  const option = 'flex h-12 flex-1 cursor-pointer items-center justify-center gap-2 rounded-md border border-line font-semibold hover:bg-sunken has-focus-visible:outline-2 has-focus-visible:outline-primary';

  return (
    <Modal title="Photo of the bill" description="Lay the bill flat. All of it must show." onClose={onClose} busy={busy} className="w-[560px]">
      <div className="space-y-3">
        <div className="flex gap-2">
          <label className={option}>
            <ImageUp size={18} aria-hidden /> Upload an image
            <input
              type="file"
              accept="image/*"
              className="sr-only"
              disabled={busy}
              onChange={(e) => {
                const [file] = e.target.files;
                e.target.value = ''; // else choosing the same file again does nothing
                if (file) save(file);
              }}
            />
          </label>
          <button
            type="button"
            aria-pressed={scanning}
            disabled={busy}
            onClick={() => {
              setError('');
              setScanning(!scanning);
            }}
            className={cn(option, scanning && 'border-primary bg-primary-tint')}
          >
            <QrCode size={18} aria-hidden /> Scan with a phone
          </button>
        </div>
        <FormError>{error}</FormError>
        {scanning && (
          <ScanWithPhone
            onPhoto={(picture) => {
              setScanning(false);
              save(picture, true);
            }}
          />
        )}
      </div>
    </Modal>
  );
}

export function ShowBillPhoto({ delivery, onRetake, onDelete, onClose }) {
  const [deleting, setDeleting] = useState(false);
  const { save, busy, error } = useSave(onDelete);
  const photo = useQuery({
    queryKey: ['bill-photo', delivery.id],
    queryFn: () => readBillPhoto(delivery.id),
    gcTime: 0, // else a deleted or replaced photo shows again until the new one is loaded
  });
  return (
    <Modal title={`Bill of ${purchaseNo(delivery.grnNo)}`} description={delivery.supplier.name} busy={busy} onClose={onClose} className="w-[800px]">
      {photo.isPending && <p className="p-4 text-muted">Opening...</p>}
      {photo.isError && <p className="rounded-lg bg-danger-tint p-3 text-danger">The photo could not be opened. Close this and try again.</p>}
      {photo.data && <img src={photo.data} alt={`Supplier's bill of ${purchaseNo(delivery.grnNo)}`} className="w-full rounded-lg" />}
      <div className="mt-2 space-y-2">
        <FormError>{deleting && (error || 'The photo cannot be brought back. The purchase stays.')}</FormError>
        {/* "Yes, delete it" is not where "Delete the photo" was, so a double click deletes nothing. */}
        <div className="flex gap-2">
          <Button variant="outline" className="flex-1" disabled={busy} onClick={() => setDeleting(!deleting)}>
            {deleting ? 'Keep the photo' : 'Delete the photo'}
          </Button>
          <Button variant={deleting ? 'danger' : 'outline'} className="flex-1" disabled={busy} onClick={() => (deleting ? save() : onRetake())}>
            {deleting ? 'Yes, delete it' : 'Take the photo again'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
