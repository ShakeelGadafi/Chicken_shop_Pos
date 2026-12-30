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
import { errorMessage } from '@/lib/utils';

const toDataUrl = (blob) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });

/** `photo` is the data URL that TakePhoto gave. */
export const sendBillPhoto = (deliveryId, photo) =>
  api.put(`/deliveries/${deliveryId}/photo`, Uint8Array.from(atob(photo.split(',')[1]), (c) => c.charCodeAt(0)), {
    headers: { 'Content-Type': 'image/jpeg' },
  });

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

/** Upload a picture, or take it with a phone. Gives onPhoto a small JPEG as a data URL. */
export function TakePhoto({ onPhoto, onClose }) {
  const [scanning, setScanning] = useState(false); // with a phone

  const { save, busy, error, setError } = useSave(async (source, fromPhone) => {
    let photo;
    try {
      photo = await toDataUrl(fromPhone ? source : await shrinkPhoto(source, 1400, 0.6)); // small enough for the backups, and still readable
    } catch {
      throw problem('This photo could not be read. Try again.');
    }
    await onPhoto(photo);
  });

  return (
    <Modal title="Photo of the bill" description="Lay the bill flat. All of it must show." onClose={onClose} busy={busy} className="w-[640px]">
      <div className="space-y-3">
        {scanning && (
          <ScanWithPhone
            onPhoto={(picture) => {
              setScanning(false);
              save(picture, true);
            }}
          />
        )}
        <FormError>{error}</FormError>
        <div className="flex gap-2">
          <label className="flex h-12 flex-1 cursor-pointer items-center justify-center gap-2 rounded-md px-5 border border-line font-semibold hover:bg-sunken has-focus-visible:outline-2 has-focus-visible:outline-primary">
            <ImageUp size={18} aria-hidden /> Upload a picture
            <input
              type="file"
              accept="image/*"
              className="sr-only"
              disabled={busy}
              onChange={(e) => {
                const [file] = e.target.files;
                e.target.value = ''; // else choosing the same picture again does nothing
                if (file) save(file);
              }}
            />
          </label>
          {!scanning && (
            <Button
              variant="outline"
              size="lg"
              className="flex-1"
              disabled={busy}
              onClick={() => {
                setError('');
                setScanning(true);
              }}
            >
              <QrCode size={18} aria-hidden /> Scan QR with a phone
            </Button>
          )}
        </div>
      </div>
    </Modal>
  );
}

export function ShowBillPhoto({ delivery, onRetake, onClose }) {
  const photo = useQuery({
    queryKey: ['bill-photo', delivery.id],
    queryFn: async () => toDataUrl((await api.get(`/deliveries/${delivery.id}/photo`, { responseType: 'blob' })).data),
  });
  return (
    <Modal title={`Bill of Purchase ${delivery.grnNo}`} description={delivery.supplier.name} onClose={onClose} className="w-[800px]">
      {photo.isPending && <p className="p-4 text-muted">Opening...</p>}
      {photo.isError && <p className="rounded-lg bg-danger-tint p-3 text-danger">The photo could not be opened. Close this and try again.</p>}
      {photo.data && <img src={photo.data} alt={`Supplier's bill of Purchase ${delivery.grnNo}`} className="w-full rounded-lg" />}
      <Button variant="outline" className="mt-3 w-full" onClick={onRetake}>
        Take the photo again
      </Button>
    </Modal>
  );
}
