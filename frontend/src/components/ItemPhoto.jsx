import { Drumstick, ShoppingBasket } from 'lucide-react';
import { cn } from '@/lib/utils';

const base = import.meta.env.VITE_API_URL.replace(/\/$/, '');

/** The item's photo, or a plain picture until one is added. The name is always written next to it. */
export const ItemPhoto = ({ item, className, iconSize = 18 }) => {
  if (item.photo) return <img src={base + item.photo} alt="" className={cn('object-cover', className)} />;
  const Icon = item.chickenRole ? Drumstick : ShoppingBasket;
  return (
    <span className={cn('grid place-items-center bg-sunken text-muted', className)}>
      <Icon size={iconSize} strokeWidth={1.5} aria-hidden />
    </span>
  );
};

/** Shrinks a chosen photo to a small JPEG before it is sent. */
export const shrinkPhoto = async (file) => {
  const image = await createImageBitmap(file);
  const scale = Math.min(1, 480 / Math.max(image.width, image.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const context = canvas.getContext('2d');
  context.fillStyle = '#fff'; // JPEG has no see-through parts; without this they turn black
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.82));
};
