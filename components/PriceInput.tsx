import React, { useState, useEffect } from 'react';

interface PriceInputProps {
  value: number;
  onChange: (val: number) => void;
  placeholder?: string;
  className?: string;
}

const parseCurrency = (str: string): number => {
  if (!str) return 0;
  let clean = str.replace(/[^0-9.,]/g, '');
  if (clean.includes(',') && clean.includes('.')) {
    clean = clean.replace(/\./g, '').replace(',', '.');
  } else if (clean.includes(',')) {
    clean = clean.replace(',', '.');
  }
  const val = parseFloat(clean);
  return isNaN(val) ? 0 : val;
};

export const PriceInput: React.FC<PriceInputProps> = ({
  value,
  onChange,
  placeholder,
  className,
}) => {
  const [localVal, setLocalVal] = useState(
    value === 0 ? '' : value.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  );

  useEffect(() => {
    const currentParsed = parseCurrency(localVal);
    if (currentParsed !== value) {
      setLocalVal(
        value === 0 && !localVal
          ? ''
          : value.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
      );
    }
  }, [value]);

  return (
    <input
      type="text"
      inputMode="decimal"
      value={localVal}
      placeholder={placeholder}
      className={className}
      onFocus={(e) => e.target.select()}
      onBlur={() => {
        const parsed = parseCurrency(localVal);
        if (parsed !== 0 || localVal !== '') {
          setLocalVal(parsed.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
        }
      }}
      onChange={(e) => {
        const sanitized = e.target.value.replace(/[^0-9.,]/g, '');
        setLocalVal(sanitized);
        onChange(parseCurrency(sanitized));
      }}
    />
  );
};
