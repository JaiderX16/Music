import { Slider as GlisseSlider } from 'glisse';

interface SliderProps {
  value: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
  ariaLabel: string;
  className?: string;
  disabled?: boolean;
}

export function Slider({ value, max, step, onChange, ariaLabel, className, disabled = false }: SliderProps) {
  return (
    <GlisseSlider
      value={value}
      min={0}
      max={max}
      step={step}
      onValueChange={onChange}
      aria-label={ariaLabel}
      className={className}
      disabled={disabled}
    />
  );
}
