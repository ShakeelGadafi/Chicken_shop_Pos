import { Delete } from 'lucide-react';
import { cn } from '@/lib/utils';

const key = 'h-12 rounded-md border border-line bg-sunken text-lg font-semibold hover:bg-line active:bg-line';

/** Large number keys for a box that can also be typed in. The box keeps the cursor. */
export const NumPad = ({ onPress, onDelete }) => (
  <div className="grid grid-cols-3 gap-2" onMouseDown={(e) => e.preventDefault()}>
    {['7', '8', '9', '4', '5', '6', '1', '2', '3', '.', '0'].map((char) => (
      <button key={char} type="button" tabIndex={-1} className={key} onClick={() => onPress(char)}>
        {char}
      </button>
    ))}
    <button type="button" tabIndex={-1} aria-label="Delete last digit" className={cn(key, 'grid place-items-center')} onClick={onDelete}>
      <Delete size={20} aria-hidden />
    </button>
  </div>
);
