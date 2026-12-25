import { Bean, Candy, Carrot, Cookie, Croissant, CupSoda, Droplet, Drumstick, Egg, Fish, Ham, Milk, ShoppingBasket, Soup, SprayCan, Wheat } from 'lucide-react';
import { ChickenPicture } from '@/components/ChickenPicture';
import { cn } from '@/lib/utils';

const base = import.meta.env.VITE_API_URL.replace(/\/$/, '');

// First match wins. Only a hint for the eye until a photo is added.
const PICTURES = [
  [/soap|shampoo|washing|detergent/i, SprayCan],
  [/sausage|\bham\b|bacon/i, Ham],
  [/chicken|gizzard|nugget/i, Drumstick],
  [/egg/i, Egg],
  [/bread|bun|roll/i, Croissant],
  [/biscuit|cookie/i, Cookie],
  [/dhal|lentil|bean|gram/i, Bean],
  [/rice|flour|noodle/i, Wheat],
  [/sugar|sweet|toffee/i, Candy],
  [/milk|curd|yoghurt/i, Milk],
  [/curry|powder|spice|chilli|salt/i, Soup],
  [/oil|ghee/i, Droplet],
  [/onion|potato|carrot|tomato/i, Carrot],
  [/fish|prawn/i, Fish],
  [/drink|cola|soda|water|juice/i, CupSoda],
];
// Each category keeps its own colour, so the eye finds the shelf before the name.
const TINTS = ['bg-primary-tint text-primary', 'bg-warn-tint text-warn', 'bg-sunken text-muted', 'bg-good-tint text-good'];

/** The item's photo, or a plain picture until one is added. The name is always written next to it. */
export const ItemPhoto = ({ item, className, iconSize = 18 }) => {
  if (item.photo) return <img src={base + item.photo} alt="" className={cn('object-cover', className)} />;
  const Icon = PICTURES.find(([words]) => words.test(item.name))?.[1] ?? ShoppingBasket;
  return (
    <span className={cn('grid place-items-center', TINTS[item.categoryId % TINTS.length] ?? TINTS[2], className)}>
      {item.chickenRole ? <ChickenPicture name={item.name} /> : <Icon size={iconSize} strokeWidth={1.5} aria-hidden />}
    </span>
  );
};

/** Shrinks a chosen photo to a small JPEG before it is sent. */
export const shrinkPhoto = async (file, size = 480, quality = 0.82) => {
  const image = await createImageBitmap(file);
  const scale = Math.min(1, size / Math.max(image.width, image.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const context = canvas.getContext('2d');
  context.fillStyle = '#fff'; // JPEG has no see-through parts; without this they turn black
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
};
