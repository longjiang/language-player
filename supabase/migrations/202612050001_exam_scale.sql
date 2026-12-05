-- SPEC-129 — Learning Path: tag exam rows with the HSK syllabus they belong to.
--
-- The six existing Chinese HSK rows are the 2010 syllabus; the 2025 syllabus
-- (levels 1-6 plus the advanced 7-9 band) is seeded alongside them. The year is
-- also appended to the titles so editorial views and the page's milestones can
-- tell the two sets apart. Additive and idempotent.

begin;

alter table public.exams add column if not exists scale text;

alter table public.exams drop constraint if exists exams_scale_check;
alter table public.exams
  add constraint exams_scale_check
  check (scale is null or scale in ('hsk_2010', 'hsk_2025'));

update public.exams
   set scale = 'hsk_2010'
 where scale is null
   and title ilike '%HSK%';

update public.exams
   set title = title || ' (2010)'
 where scale = 'hsk_2010'
   and title not like '%(2010)%';

insert into public.exams (status, created_by, created_on, title, l2, level, url, scale)
select 'draft', 1, now(), v.title, 'zh', v.level,
       'http://www.chinesetest.cn/gosign.do?id=1&lid=0#', 'hsk_2025'
  from (values
    ('1',   'Chinese Proficiency Test (HSK) Level 1 (2025)'),
    ('2',   'Chinese Proficiency Test (HSK) Level 2 (2025)'),
    ('3',   'Chinese Proficiency Test (HSK) Level 3 (2025)'),
    ('4',   'Chinese Proficiency Test (HSK) Level 4 (2025)'),
    ('5',   'Chinese Proficiency Test (HSK) Level 5 (2025)'),
    ('6',   'Chinese Proficiency Test (HSK) Level 6 (2025)'),
    ('7-9', 'Chinese Proficiency Test (HSK) Level 7-9 (2025)')
  ) as v(level, title)
 where not exists (
   select 1 from public.exams e
    where e.l2 = 'zh' and e.level = v.level and e.scale = 'hsk_2025'
 );

commit;
