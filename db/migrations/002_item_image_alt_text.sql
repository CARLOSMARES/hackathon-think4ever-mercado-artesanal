-- Texto alternativo de las imágenes. Repetible: solo añade la columna si falta.
SET @add_alt_text = IF(
  (SELECT COUNT(*) FROM information_schema.columns
   WHERE table_schema = DATABASE() AND table_name = 'item_images' AND column_name = 'alt_text') = 0,
  'ALTER TABLE item_images ADD COLUMN alt_text VARCHAR(255) NULL AFTER file_path',
  'DO 0'
);
PREPARE add_alt_text FROM @add_alt_text;
EXECUTE add_alt_text;
DEALLOCATE PREPARE add_alt_text;