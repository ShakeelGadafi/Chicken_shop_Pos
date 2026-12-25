import { useQuery } from '@tanstack/react-query';
import { Camera, ImageUp } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { shrinkPhoto } from '@/components/ItemPhoto';
import { FormError } from '@/components/LoginCard';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { api } from '@/lib/api';
import { problem, useSave } from '@/lib/queries';
import { purchaseNo } from '@/lib/utils';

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

export const readBillPhoto = async (deliveryId) => toDataUrl((await api.get(`/deliveries/${deliveryId}/photo`, { responseType: 'blob' })).data);

/** The camera of this computer, or a picture file. Gives onPhoto a small JPEG as a data URL. */
export function TakePhoto({ onPhoto, onClose }) {
  const video = useRef(null);
  const [camera, setCamera] = useState('starting'); // starting, on, none

  useEffect(() => {
    let stream;
    let closed = false;
    const stop = () => stream?.getTracks().forEach((t) => t.stop());
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } } });
        if (closed) return stop();
        video.current.srcObject = stream;
        await video.current.play();
        setCamera('on');
      } catch {
        if (!closed) setCamera('none');
      }
    })();
    return () => {
      closed = true;
      stop();
    };
  }, []);

  const { save, busy, error } = useSave(async (source) => {
    let photo;
    try {
      photo = await toDataUrl(await shrinkPhoto(source, 1400, 0.6)); // small enough for the backups, and still readable
    } catch {
      throw problem('This photo could not be read. Try again.');
    }
    await onPhoto(photo);
  });

  return (
    <Modal title="Photo of the bill" description="Lay the bill flat. All of it must show." onClose={onClose} busy={busy} className="w-[640px]">
      <div className="space-y-3">
        {/* Hidden, not removed: the camera needs somewhere to show its picture. */}
        <video ref={video} muted playsInline aria-label="What the camera sees" className={camera === 'on' ? 'max-h-[60vh] w-full rounded-lg bg-black object-contain' : 'hidden'} />
        {camera === 'starting' && <p className="rounded-lg bg-sunken p-4 text-center text-muted">Starting the camera...</p>}
        {camera === 'none' && <p className="rounded-lg bg-warn-tint p-4 text-center text-warn">No camera was found. Connect one, or choose a picture.</p>}
        <FormError>{error}</FormError>
        <div className="flex gap-2">
          <label className="flex h-12 flex-1 cursor-pointer items-center justify-center gap-2 rounded-md border border-line font-semibold hover:bg-sunken has-focus-visible:outline-2 has-focus-visible:outline-primary">
            <ImageUp size={18} aria-hidden /> Choose a picture
            <input type="file" accept="image/*" className="sr-only" disabled={busy} onChange={(e) => e.target.files[0] && save(e.target.files[0])} />
          </label>
          {camera === 'on' && (
            <Button size="lg" className="flex-1" disabled={busy} onClick={() => save(video.current)}>
              <Camera size={18} aria-hidden /> Take photo
            </Button>
          )}
        </div>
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
