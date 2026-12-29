-- Add category column to menus so sellable items can be grouped into drinks vs toppings
ALTER TABLE public.menus
  ADD COLUMN IF NOT EXISTS category text NOT NULL DEFAULT 'drink';

-- Backfill any existing topping-named sellable menus
UPDATE public.menus
SET category = 'topping'
WHERE is_base_recipe = false
  AND (
    lower(name) LIKE '%ท็อปปิ้ง%'
    OR lower(name) LIKE '%ไข่มุก%'
    OR lower(name) LIKE '%เจลลี่%'
    OR lower(name) LIKE '%บุก%'
    OR lower(name) LIKE '%พุดดิ้ง%'
    OR lower(name) LIKE '%ครีมชีส%'
    OR lower(name) LIKE '%topping%'
  );
