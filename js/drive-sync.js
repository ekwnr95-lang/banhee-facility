import { formatStamp } from './utils.js';
import {
  sanitizeLoadedDB,
  getActiveSite,
  countAllEquipments,
  saveRememberedFileHandle,
  getRememberedFileHandle,
  loadDriveConfig,
  saveDriveConfig
} from './storage.js';

export function hasFileSystemAPI() {
  return typeof window.showOpenFilePicker === 'function' && typeof window.showSaveFilePicker === 'function';
}

export function explainFilePickerError(e, actionLabel) {
  const name = (e && e.name) ? e.name : 'Error';
  const msg = (e && e.message) ? e.message : String(e || '');
  if (window.location.protocol === 'file:' || !window.isSecureContext) {
    return `현재 file:// 로 열려 브라우저 보안 정책상 파일 직접 연결이 차단되었습니다. start-app.bat을 실행해 http://localhost:8765 주소로 열어주세요. (${name})`;
  }
  if (name === 'SecurityError' || name === 'NotAllowedError') {
    return `${actionLabel} 권한이 거부되었거나 보호된 폴더입니다. '내 드라이브' 안의 하위 폴더(예: 설비DB)를 지정해 주세요. (${name}: ${msg})`;
  }
  return `${actionLabel}에 실패했습니다. (${name}: ${msg})`;
}

export class DriveSyncManager {
  constructor({ getDB, applyLoadedDB, onStatusChange, onBackupAction, showToast, openConfirm }) {
    this.getDB = getDB;
    this.applyLoadedDB = applyLoadedDB;
    this.onStatusChange = onStatusChange;
    this.onBackupAction = onBackupAction;
    this.showToast = showToast;
    this.openConfirm = openConfirm;

    this.localFileHandle = null;
    this.rememberedHandle = null;
    this.localFileName = '';
    this.driveAccessToken = null;
    this.driveFileId = null;
    this.dirty = false;
    this.autoSyncTimer = null;
    this.localAutoSave = true;
    this.driveAutoSync = false;
  }

  async init() {
    const cfg = await loadDriveConfig();
    this.driveAutoSync = cfg.autoSync;
    try {
      const remembered = await getRememberedFileHandle();
      if (remembered && remembered.name) {
        this.rememberedHandle = remembered;
        this.localFileName = remembered.name;
      }
    } catch (e) {}
    this.emitStatus();
    return { cfg, rememberedHandle: this.rememberedHandle };
  }

  markDirty() {
    this.dirty = true;
    this.emitStatus();
    clearTimeout(this.autoSyncTimer);
    if (this.localFileHandle && this.localAutoSave) {
      this.autoSyncTimer = setTimeout(() => { this.saveToLocalFile(true); }, 600);
      return;
    }
    if (this.driveAccessToken && this.driveAutoSync && navigator.onLine) {
      this.autoSyncTimer = setTimeout(() => { this.pushToGoogleDrive(true); }, 2000);
    }
  }

  emitStatus() {
    let dotClass = '';
    let label = '기기 자동 저장 · Drive 미연결';

    if (!navigator.onLine) {
      dotClass = 'dirty';
      label = '오프라인 · 기기 자동 저장';
    } else if (this.driveAccessToken) {
      dotClass = this.dirty ? 'dirty' : 'synced';
      label = this.dirty ? 'Drive 연결됨 · 미동기화 변경' : 'Google Drive 동기화 완료';
    } else if (this.localFileHandle) {
      dotClass = this.dirty ? 'dirty' : 'synced';
      label = this.dirty ? `파일(${this.localFileName}) 미저장` : `Drive 폴더 저장됨`;
    } else if (this.rememberedHandle) {
      dotClass = '';
      label = `이전 파일(${this.rememberedHandle.name}) 재연결 가능`;
    }

    this.onStatusChange({
      dotClass,
      label,
      localConnected: Boolean(this.localFileHandle),
      localFileName: this.localFileName,
      hasRememberedHandle: Boolean(this.rememberedHandle && !this.localFileHandle),
      driveConnected: Boolean(this.driveAccessToken)
    });
  }

  async reconnectRememberedFile() {
    if (!this.rememberedHandle) return { ok: false, message: '기억된 파일 핸들이 없습니다.' };
    try {
      const perm = await this.rememberedHandle.requestPermission({ mode: 'readwrite' });
      if (perm !== 'granted') {
        return { ok: false, message: '파일 읽기/쓰기 권한이 거부되었습니다.' };
      }
      this.localFileHandle = this.rememberedHandle;
      this.localFileName = this.localFileHandle.name;
      await this.readFromLocalFile();
      return { ok: true, message: `${this.localFileName} 재연결 완료` };
    } catch (e) {
      return { ok: false, message: explainFilePickerError(e, '파일 재연결') };
    }
  }

  async createAndLinkLocalFile() {
    if (window.location.protocol === 'file:' || !window.isSecureContext) {
      throw new Error('현재 file:// 로 열려 파일 직접 연결이 차단됩니다. start-app.bat으로 http://localhost:8765 주소를 열어주세요.');
    }
    if (!hasFileSystemAPI()) {
      throw new Error('현재 브라우저는 로컬 파일 직접 연결을 지원하지 않습니다. Chrome/Edge(PC)를 사용해 주세요.');
    }
    const handle = await window.showSaveFilePicker({
      suggestedName: 'facility_db.json',
      types: [{ description: '설비 DB JSON', accept: { 'application/json': ['.json'] } }]
    });
    this.localFileHandle = handle;
    this.rememberedHandle = handle;
    this.localFileName = handle.name;
    await saveRememberedFileHandle(handle);
    return this.saveToLocalFile(false);
  }

  async openAndLinkLocalFile() {
    if (window.location.protocol === 'file:' || !window.isSecureContext) {
      throw new Error('현재 file:// 로 열려 파일 직접 연결이 차단됩니다. start-app.bat으로 http://localhost:8765 주소를 열어주세요.');
    }
    if (!hasFileSystemAPI()) {
      throw new Error('현재 브라우저는 로컬 파일 직접 연결을 지원하지 않습니다. Chrome/Edge(PC)를 사용해 주세요.');
    }
    const [handle] = await window.showOpenFilePicker({
      multiple: false,
      types: [{ description: '설비 DB JSON', accept: { 'application/json': ['.json'] } }]
    });
    this.localFileHandle = handle;
    this.rememberedHandle = handle;
    this.localFileName = handle.name;
    await saveRememberedFileHandle(handle);
    return this.readFromLocalFile();
  }

  async saveToLocalFile(silent = false) {
    if (!this.localFileHandle) return { ok: false };
    try {
      const writable = await this.localFileHandle.createWritable();
      await writable.write(JSON.stringify(this.getDB(), null, 2));
      await writable.close();
      this.dirty = false;
      this.emitStatus();
      await this.onBackupAction(`Drive 폴더 저장 (${this.localFileName})`);
      const msg = `연결됨: ${this.localFileName} · 저장 완료 (${formatStamp(new Date().toISOString())})`;
      if (!silent) this.showToast(`${this.localFileName}에 저장했습니다.`);
      return { ok: true, message: msg };
    } catch (err) {
      const msg = `파일 저장 실패: ${err.message || err}`;
      if (!silent) this.showToast('파일 저장 권한이 필요하거나 저장에 실패했습니다.');
      return { ok: false, message: msg };
    }
  }

  async readFromLocalFile() {
    if (!this.localFileHandle) return { ok: false };
    const file = await this.localFileHandle.getFile();
    const text = await file.text();
    const parsed = JSON.parse(text);
    const curSite = getActiveSite(this.getDB()) || this.getDB();
    const sanitized = sanitizeLoadedDB(parsed, curSite && curSite.facilityMeta);
    if (!sanitized) throw new Error('올바른 설비 DB JSON 형식이 아닙니다.');
    this.dirty = false;
    await this.applyLoadedDB(sanitized, true);
    await this.onBackupAction(`Drive 폴더 불러오기 (${this.localFileName})`);
    this.emitStatus();
    const totalCount = countAllEquipments(sanitized);
    const siteCount = Array.isArray(sanitized.sites) ? sanitized.sites.length : 1;
    const msg = `연결됨: ${this.localFileName} · ${siteCount}개 현장, 총 ${totalCount}대 불러옴`;
    this.showToast(`${this.localFileName}에서 ${siteCount}개 현장(${totalCount}대)을 불러왔습니다.`);
    return { ok: true, message: msg };
  }

  // --- Google Drive API v3 (OAuth 2.0 via GIS) ---
  loadGisScript() {
    return new Promise((resolve, reject) => {
      if (window.google && window.google.accounts && window.google.accounts.oauth2) {
        resolve();
        return;
      }
      const existing = document.getElementById('gis-client-script');
      if (existing) {
        existing.addEventListener('load', () => resolve());
        existing.addEventListener('error', () => reject(new Error('Google 로그인 스크립트 로드 실패')));
        return;
      }
      const s = document.createElement('script');
      s.id = 'gis-client-script';
      s.src = 'https://accounts.google.com/gsi/client';
      s.async = true;
      s.defer = true;
      s.onload = () => resolve();
      s.onerror = () => reject(new Error('오프라인 상태이거나 Google 로그인 스크립트를 불러올 수 없습니다.'));
      document.head.appendChild(s);
    });
  }

  async findDriveDbFile(fileName) {
    const q = encodeURIComponent(`name='${fileName.replace(/'/g, "\\'")}' and trashed=false`);
    const res = await fetch(`https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name,modifiedTime)&spaces=drive`, {
      headers: { Authorization: `Bearer ${this.driveAccessToken}` }
    });
    if (!res.ok) throw new Error(`Drive 파일 검색 오류 (${res.status})`);
    const data = await res.json();
    return (data.files && data.files[0]) || null;
  }

  async connectGoogleDrive({ clientId, fileName, autoSync, onProgress }) {
    if (!navigator.onLine) {
      throw new Error('오프라인 상태입니다. 인터넷 연결 후 Google Drive에 로그인해 주세요.');
    }
    if (window.location.protocol === 'file:') {
      throw new Error('file:// 환경에서는 Google OAuth 로그인이 차단됩니다. localhost 또는 웹 배포 주소에서 실행해 주세요.');
    }
    if (!clientId) {
      throw new Error('먼저 Google OAuth 2.0 Client ID를 입력해 주세요.');
    }
    this.driveAutoSync = Boolean(autoSync);
    await saveDriveConfig({ clientId, fileName: fileName || 'facility_db.json', autoSync: this.driveAutoSync });

    onProgress('Google 로그인 모듈 불러오는 중...');
    await this.loadGisScript();

    return new Promise((resolve, reject) => {
      const tokenClient = window.google.accounts.oauth2.initTokenClient({
        client_id: clientId,
        scope: 'https://www.googleapis.com/auth/drive.file',
        callback: async resp => {
          if (resp.error) {
            reject(new Error(`Google 로그인 실패: ${resp.error}`));
            return;
          }
          this.driveAccessToken = resp.access_token;
          this.emitStatus();
          try {
            const fname = fileName || 'facility_db.json';
            const found = await this.findDriveDbFile(fname);
            if (found) {
              this.driveFileId = found.id;
              resolve(`Google Drive 연결됨 · 원격 DB 발견 (${fname}, 수정: ${formatStamp(found.modifiedTime)})`);
            } else {
              this.driveFileId = null;
              resolve(`Google Drive 연결됨 · 원격에 "${fname}" 없음 ([Drive로 저장]으로 첫 생성)`);
            }
          } catch (e) {
            resolve(`Google Drive 연결됨 (파일 조회 오류: ${e.message})`);
          }
        }
      });
      tokenClient.requestAccessToken({ prompt: '' });
    });
  }

  async pushToGoogleDrive(silent = false, onProgress) {
    if (!this.driveAccessToken) return { ok: false, message: 'Google Drive에 먼저 연결해 주세요.' };
    if (!navigator.onLine) return { ok: false, message: '오프라인 상태입니다. 온라인 복구 후 다시 시도해 주세요.' };
    const cfg = await loadDriveConfig();
    const fileName = cfg.fileName || 'facility_db.json';

    try {
      if (onProgress) onProgress('Google Drive에 저장(Push) 중...');
      if (!this.driveFileId) {
        const found = await this.findDriveDbFile(fileName);
        if (found) this.driveFileId = found.id;
      }
      const boundary = '-------facility_pwa_boundary_' + Date.now();
      const metadata = this.driveFileId ? { name: fileName } : { name: fileName, mimeType: 'application/json' };
      const body = [
        `--${boundary}`,
        'Content-Type: application/json; charset=UTF-8',
        '',
        JSON.stringify(metadata),
        `--${boundary}`,
        'Content-Type: application/json; charset=UTF-8',
        '',
        JSON.stringify(this.getDB(), null, 2),
        `--${boundary}--`
      ].join('\r\n');

      const url = this.driveFileId
        ? `https://www.googleapis.com/upload/drive/v3/files/${this.driveFileId}?uploadType=multipart&fields=id,modifiedTime`
        : `https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,modifiedTime`;

      const res = await fetch(url, {
        method: this.driveFileId ? 'PATCH' : 'POST',
        headers: {
          Authorization: `Bearer ${this.driveAccessToken}`,
          'Content-Type': `multipart/related; boundary=${boundary}`
        },
        body
      });
      if (!res.ok) {
        if (res.status === 401) {
          this.driveAccessToken = null;
          this.emitStatus();
        }
        throw new Error(`Drive 업로드 실패 (${res.status})`);
      }
      const saved = await res.json();
      this.driveFileId = saved.id;
      this.dirty = false;
      this.emitStatus();
      await this.onBackupAction('Google Drive Push');
      const msg = `Drive 저장 완료: ${fileName} (${formatStamp(saved.modifiedTime || new Date().toISOString())})`;
      if (!silent) this.showToast('Google Drive에 DB를 저장했습니다.');
      return { ok: true, message: msg };
    } catch (err) {
      const msg = `Push 오류: ${err.message}`;
      if (!silent) this.showToast('Google Drive 저장에 실패했습니다.');
      return { ok: false, message: msg };
    }
  }

  async pullFromGoogleDrive(onProgress) {
    if (!this.driveAccessToken) return { ok: false, message: 'Google Drive에 먼저 연결해 주세요.' };
    if (!navigator.onLine) return { ok: false, message: '오프라인 상태입니다.' };
    const cfg = await loadDriveConfig();
    const fileName = cfg.fileName || 'facility_db.json';

    try {
      if (onProgress) onProgress('Google Drive에서 DB 검색 중...');
      const found = await this.findDriveDbFile(fileName);
      if (!found) {
        return { ok: false, message: `Drive에 "${fileName}" 파일이 아직 없습니다. 먼저 [Drive로 저장]을 눌러 생성하세요.` };
      }
      this.driveFileId = found.id;
      const res = await fetch(`https://www.googleapis.com/drive/v3/files/${this.driveFileId}?alt=media`, {
        headers: { Authorization: `Bearer ${this.driveAccessToken}` }
      });
      if (!res.ok) throw new Error(`Drive 다운로드 실패 (${res.status})`);
      const parsed = await res.json();
      const curSite = getActiveSite(this.getDB()) || this.getDB();
      const sanitized = sanitizeLoadedDB(parsed, curSite && curSite.facilityMeta);
      if (!sanitized) throw new Error('Drive 파일의 DB 형식이 올바르지 않습니다.');

      const remoteStamp = formatStamp(sanitized.updatedAt || found.modifiedTime);
      const localStamp = formatStamp(this.getDB().updatedAt);

      const remoteTotal = countAllEquipments(sanitized);
      const localTotal = countAllEquipments(this.getDB());
      const remoteSites = Array.isArray(sanitized.sites) ? sanitized.sites.length : 1;

      return await new Promise(resolve => {
        this.openConfirm({
          title: 'Google Drive DB 불러오기',
          desc: `Drive 파일(${remoteSites}개 현장 · ${remoteTotal}대, 수정: ${remoteStamp})로 현재 기기 데이터(${localTotal}대, 수정: ${localStamp})를 교체할까요?`,
          okText: '불러오기 적용',
          okStyle: 'btn-primary',
          onOk: async () => {
            this.dirty = false;
            await this.applyLoadedDB(sanitized, true);
            await this.onBackupAction('Google Drive Pull');
            this.emitStatus();
            this.showToast(`Google Drive에서 ${remoteSites}개 현장(${remoteTotal}대)을 불러왔습니다.`);
            resolve({ ok: true, message: `Drive 불러오기 완료: ${fileName} (${remoteSites}개 현장 · ${remoteTotal}대)` });
          },
          onCancel: () => resolve({ ok: false, message: '불러오기를 취소했습니다.' })
        });
      });
    } catch (err) {
      return { ok: false, message: `Pull 오류: ${err.message}` };
    }
  }
}
