-- Read-only. No individual household identifiers are returned.
WITH selected AS (
  SELECT tenant FROM hosting_existing_selection
), eligible AS (
  SELECT s.tenant FROM selected s JOIN households h ON h.id=s.tenant
  WHERE h.disabled=0 AND h.id NOT LIKE 'review-%'
)
SELECT
  19 AS expected,
  (SELECT COUNT(*) FROM selected) AS selected,
  (SELECT COUNT(*) FROM eligible) AS eligible,
  (SELECT COUNT(*) FROM selected)-(SELECT COUNT(*) FROM eligible) AS ineligible,
  (SELECT COUNT(*) FROM hosting_existing_households) AS already_frozen,
  EXISTS (SELECT 1 FROM hosting_cutover WHERE id=1) AS cutover_complete
;
