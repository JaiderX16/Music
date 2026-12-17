import { Slider as GlisseSlider } from 'glisse';

interface SliderProps {
  value: number;
  min?: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
  ariaLabel: string;
  className?: string;
  disabled?: boolean;
}

export function Slider({ value, min = 0, max, step, onChange, ariaLabel, className, disabled = false }: SliderProps) {
  return (
    <GlisseSlider
      value={value}
      min={min}
      max={max}
      step={step}
      onValueChange={onChange}
      aria-label={ariaLabel}
      className={className}
      disabled={disabled}
    />
  );
}
