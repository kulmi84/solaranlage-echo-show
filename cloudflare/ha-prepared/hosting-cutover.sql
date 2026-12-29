-- Apply both statements as one D1 batch, only after the privately stored selection is loaded.
-- No recently created household may gain the free tariff by falling inside a later time window.
INSERT INTO hosting_existing_households(tenant)
  SELECT s.tenant FROM hosting_existing_selection s
  JOIN households h ON h.id=s.tenant
  WHERE h.disabled=0 AND h.id NOT LIKE 'review-%'
    AND NOT EXISTS (SELECT 1 FROM hosting_cutover WHERE id=1)
    AND NOT EXISTS (SELECT 1 FROM hosting_existing_households)
    AND (SELECT COUNT(*) FROM hosting_existing_selection)=19
    AND (SELECT COUNT(*) FROM hosting_existing_selection s2
         JOIN households h2 ON h2.id=s2.tenant WHERE h2.disabled=0 AND h2.id NOT LIKE 'review-%')=19;
INSERT INTO hosting_cutover(id)
  SELECT 1 WHERE (SELECT COUNT(*) FROM hosting_existing_households)=19
    AND (SELECT COUNT(*) FROM hosting_existing_selection)=19
    AND NOT EXISTS (SELECT 1 FROM hosting_existing_households g
                    WHERE NOT EXISTS (SELECT 1 FROM hosting_existing_selection s WHERE s.tenant=g.tenant))
  ON CONFLICT(id) DO NOTHING;
