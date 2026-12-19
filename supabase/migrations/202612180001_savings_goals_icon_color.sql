-- Additive visual customization columns for Savings Goals ("Target")
-- Strategy A: nullable text columns with canonical CHECK constraints;
-- legacy rows remain NULL on disk and resolve deterministically at read time.

ALTER TABLE public.savings_goals
  ADD COLUMN IF NOT EXISTS icon text,
  ADD COLUMN IF NOT EXISTS color text;

ALTER TABLE public.savings_goals
  DROP CONSTRAINT IF EXISTS savings_goals_icon_check,
  ADD CONSTRAINT savings_goals_icon_check CHECK (
    icon IS NULL OR icon IN (
      'Tabungan', 'Belanja', 'Makanan', 'Rumah', 'Transportasi',
      'Peralatan', 'Kopi', 'Hadiah', 'Pekerjaan', 'Gaji',
      'Lainnya', 'Kesehatan', 'Tagihan', 'Pesawat', 'Buku',
      'Pendidikan', 'Hewan', 'Musik', 'Telepon', 'Bus',
      'Internet', 'Olahraga', 'Pakaian', 'Bensin', 'Kereta',
      'Sepeda', 'Film', 'Listrik', 'Liburan', 'Asuransi',
      'Donasi'
    )
  );

ALTER TABLE public.savings_goals
  DROP CONSTRAINT IF EXISTS savings_goals_color_check,
  ADD CONSTRAINT savings_goals_color_check CHECK (
    color IS NULL OR color IN (
      'primary', 'azure', 'iris', 'ochre', 'pine', 'berry'
    )
  );
