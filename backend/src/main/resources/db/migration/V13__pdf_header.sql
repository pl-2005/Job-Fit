alter table draft_revision add column pdf_header jsonb;

update draft_revision d
set pdf_header=jsonb_build_object('name',f.personal_fields->'name','lines',f.personal_fields->'lines',
                                 'showPhoto',f.photo_asset_id is not null),
    layout='{"lineHeight":148,"headingScale":100,"nameScale":200}'::jsonb || d.layout
from pdf_draft p join document_final f on f.id=p.word_final_id
where p.id=d.pdf_draft_id;

alter table draft_revision add constraint pdf_header_scope
    check ((pdf_draft_id is null) = (pdf_header is null));

update document_template set sha256='dd3a42ca3752a26910f349b4b5da3cb9300aa258621d8da263b986a0bf5d896e'
where format='pdf' and resource_key='resume.html'
  and sha256='d4eb0a0f03dadae379c5856abd17af2fdd2942bbe37131d1c2af0bb2594c0dde';
