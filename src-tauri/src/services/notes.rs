use std::path::{Path, PathBuf};

use time::{OffsetDateTime, format_description::well_known::Rfc3339};
use uuid::Uuid;

use crate::database::connection::open_database;
use crate::domain::notes::{
    NoteDetail, NoteError, NoteListRequest, NotePage, NoteSaveResult, NoteSummary,
};
use crate::repositories::notes::NotesRepository;
use crate::repositories::settings::SettingsRepository;

const MAX_TITLE_LENGTH: usize = 4_000;
const MAX_CONTENT_LENGTH: usize = 4_000_000;

pub struct NotesService {
    database_path: PathBuf,
}

impl NotesService {
    pub fn new(data_directory: &Path) -> Self {
        Self {
            database_path: data_directory.join("database").join("notex.db"),
        }
    }

    pub fn create(&self) -> Result<NoteDetail, NoteError> {
        self.create_with_category(None)
    }

    pub fn create_with_category(&self, category_id: Option<&str>) -> Result<NoteDetail, NoteError> {
        let mut connection =
            open_database(&self.database_path).map_err(|_| NoteError::SaveFailed)?;
        let note = NotesRepository::create(
            &mut connection,
            &Uuid::new_v4().to_string(),
            category_id,
            &current_time()?,
        )?;
        Ok(note)
    }

    pub fn list(&self) -> Result<Vec<NoteSummary>, NoteError> {
        let connection = open_database(&self.database_path).map_err(|_| NoteError::ListFailed)?;
        let note_sort = SettingsRepository::note_sort(&connection).unwrap_or_default();
        NotesRepository::list(&connection, note_sort)
    }

    #[cfg(any(target_os = "macos", test))]
    pub(crate) fn recent_edited(&self) -> Result<Vec<crate::domain::notes::RecentNote>, NoteError> {
        let connection = crate::database::connection::open_existing_database(&self.database_path)
            .map_err(|_| NoteError::ListFailed)?;
        NotesRepository::recent_edited(&connection)
    }

    pub fn page(&self, request: NoteListRequest) -> Result<NotePage, NoteError> {
        if request.limit.is_some_and(|limit| limit == 0 || limit > 100)
            || (request.category_id.is_some() && request.uncategorized.unwrap_or(false))
            || request
                .query
                .as_ref()
                .is_some_and(|query| query.chars().count() > 200)
            || request.tag_ids.as_ref().is_some_and(|ids| {
                ids.len() > 100 || ids.iter().any(|id| id.is_empty() || id.len() > 128)
            })
            || request
                .category_id
                .as_ref()
                .is_some_and(|id| id.is_empty() || id.len() > 128)
        {
            return Err(NoteError::ValidationFailed);
        }
        let mut connection =
            open_database(&self.database_path).map_err(|_| NoteError::ListFailed)?;
        let transaction = connection
            .transaction()
            .map_err(|_| NoteError::ListFailed)?;
        let note_sort = SettingsRepository::note_sort(&transaction).unwrap_or_default();
        let page = NotesRepository::page(&transaction, &request, note_sort)?;
        transaction.commit().map_err(|_| NoteError::ListFailed)?;
        Ok(page)
    }

    pub fn get(&self, id: &str) -> Result<NoteDetail, NoteError> {
        let connection = open_database(&self.database_path).map_err(|_| NoteError::SaveFailed)?;
        NotesRepository::find_detail(&connection, id)
    }

    pub fn save(&self, id: &str, title: &str, content: &str) -> Result<NoteSaveResult, NoteError> {
        validate_note(title, content)?;
        let mut connection =
            open_database(&self.database_path).map_err(|_| NoteError::SaveFailed)?;
        let note = NotesRepository::save(&mut connection, id, title, content, &current_time()?)?;
        Ok(note)
    }

    pub fn set_pinned(&self, id: &str, pinned: bool) -> Result<NoteDetail, NoteError> {
        let mut connection =
            open_database(&self.database_path).map_err(|_| NoteError::SaveFailed)?;
        NotesRepository::set_pinned(&mut connection, id, pinned, &current_time()?)
    }

    pub fn cleanup_empty(&self, id: &str) -> Result<bool, NoteError> {
        let mut connection =
            open_database(&self.database_path).map_err(|_| NoteError::SaveFailed)?;
        NotesRepository::cleanup_empty(&mut connection, id)
    }

    pub fn save_recovery_draft(
        &self,
        id: &str,
        title: &str,
        content: &str,
        failure_code: &str,
    ) -> Result<(), NoteError> {
        validate_note(title, content)?;
        let mut connection =
            open_database(&self.database_path).map_err(|_| NoteError::RecoveryDraftSaveFailed)?;
        NotesRepository::save_recovery_draft(
            &mut connection,
            id,
            title,
            content,
            failure_code,
            &current_time()?,
        )
    }
}

pub(super) fn validate_note(title: &str, content: &str) -> Result<(), NoteError> {
    if title.chars().count() > MAX_TITLE_LENGTH || content.chars().count() > MAX_CONTENT_LENGTH {
        return Err(NoteError::ValidationFailed);
    }
    Ok(())
}

pub(super) fn current_time() -> Result<String, NoteError> {
    OffsetDateTime::now_utc()
        .format(&Rfc3339)
        .map_err(|_| NoteError::SaveFailed)
}

#[cfg(test)]
mod tests {
    use std::time::{SystemTime, UNIX_EPOCH};

    use crate::database::connection::open_existing_database;
    use crate::repositories::bootstrap::BootstrapRepository;
    use crate::repositories::notes::NotesRepository;
    use crate::services::categories::CategoriesService;
    use crate::services::trash::TrashService;

    use super::NotesService;

    fn data_directory() -> std::path::PathBuf {
        let timestamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_or(0, |duration| duration.as_nanos());
        let root = std::env::temp_dir().join(format!("notex-notes-{timestamp}"));
        let _ = std::fs::create_dir_all(root.join("database"));
        root
    }

    #[test]
    fn creates_saves_lists_and_cleans_up_empty_notes() -> Result<(), Box<dyn std::error::Error>> {
        let data_directory = data_directory();
        BootstrapRepository::initialize(&data_directory.join("database").join("notex.db"))?;
        let service = NotesService::new(&data_directory);

        let note = service.create()?;
        assert_eq!(service.list()?.len(), 1);
        service.cleanup_empty(&note.id)?;
        assert!(service.list()?.is_empty());

        let note = service.create()?;
        let saved = service.save(&note.id, "标题", "正文")?;
        assert_eq!(saved.summary.content_preview, "正文");
        assert_eq!(service.list()?[0].content_preview, "正文");
        service.cleanup_empty(&note.id)?;
        assert_eq!(service.list()?.len(), 1);

        let category = CategoriesService::new(&data_directory).create("项目资料", None)?;
        let categorized_note = service.create_with_category(Some(&category.id))?;
        assert_eq!(
            categorized_note.category_id.as_deref(),
            Some(category.id.as_str())
        );
        Ok(())
    }

    #[test]
    fn saves_hyphenated_multiline_content() -> Result<(), Box<dyn std::error::Error>> {
        let data_directory = data_directory();
        BootstrapRepository::initialize(&data_directory.join("database").join("notex.db"))?;
        let service = NotesService::new(&data_directory);
        let note = service.create()?;
        let content = "9xxxx-2xxxx\naxxxx-cxxxx\n0xxxx-2xxxx\nbxxxx-acccc\n5xxxx-ccccc\ndcccc-5cccc\n8cccc-1cccc\n8cccc-aaaaa\n6cccc-aaaaa\n3cccc-0aaaa\nccccc-daaaa\nbcccc-6aaaa\ndaaaa-bcccc\nfcccc-1bbbb\neaaaa-8aaaa\ndaaaa-4aaaa";

        let saved = service.save(&note.id, "", content)?;

        assert_eq!(service.get(&saved.id)?.content, content);
        Ok(())
    }

    #[test]
    fn recent_edited_limits_active_notes_by_edit_time() -> Result<(), Box<dyn std::error::Error>> {
        let directory = data_directory();
        let database = directory.join("database").join("notex.db");
        BootstrapRepository::initialize(&database)?;
        let mut connection = open_existing_database(&database)?;

        for index in 0..13 {
            NotesRepository::import(
                &mut connection,
                &format!("note-{index:02}"),
                if index == 11 { "" } else { "笔记" },
                "正文",
                &format!("2026-11-28T00:{index:02}:00Z"),
            )?;
        }
        NotesRepository::set_pinned(&mut connection, "note-00", true, "2026-11-28T00:00:01Z")?;
        NotesRepository::create(&mut connection, "empty", None, "2026-11-28T01:00:00Z")?;
        TrashService::new(&directory).trash("note-12")?;

        let recent = NotesService::new(&directory).recent_edited()?;
        let actual: Vec<_> = recent.iter().map(|note| note.id.as_str()).collect();
        let expected: Vec<_> = (2..=11)
            .rev()
            .map(|index| format!("note-{index:02}"))
            .collect();
        assert_eq!(actual, expected);
        assert_eq!(recent.first().map(|note| note.title.as_str()), Some(""));
        Ok(())
    }
}
