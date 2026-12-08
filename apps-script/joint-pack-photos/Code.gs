/**
 * ArcSite: Joint Pack Photo logging.
 *
 * Lives in the "Joint Pack Photo - STY4A" spreadsheet (Extensions > Apps Script) and is deployed as
 * a web app that ArcSite's Joint Packs page calls. Its URL is in ArcSite → Joint Packs → Module
 * settings.
 *
 * Photos are saved in Google Drive under the project's Joint Pack Photos folder (the folder ID in
 * the same module settings), with one folder per asset holding all of that asset's joint pack
 * photos:
 *
 *   Joint Pack Photos/
 *     SWGR-1A/
 *       Building A - SWGR-1A - 1 - Top.jpg
 *       Building A - SWGR-1A - 1 - Side.jpg
 *       Building A - SWGR-1A - 1 - Bottom.jpg
 *       Building A - SWGR-1A - 2 - Top.jpg
 *       ...
 *
 * The folder is named after the asset and is created the first time a photo for that asset is
 * saved. Each photo's file name still starts "Building - Asset - Joint Pack #".
 *
 * Updating the deployed script:
 *   1. Paste this whole file over Code.gs and save.
 *   2. Deploy > Manage deployments > edit (pencil) the existing deployment > Version: New version >
 *      Deploy. This keeps the same /exec URL, so nothing changes in ArcSite.
 *   3. Once only: select moveExistingJointPackPhotos in the toolbar and click Run. It moves the
 *      photos already logged in the sheet into their asset folders (including any in the
 *      per-joint-pack folders an earlier version of this script made, which it then removes once
 *      empty). Moving a Drive file keeps its link, so the links in the sheet keep working. It is
 *      safe to run again.
 *
 * Who took the photos (ARC-638): people who have connected Google Drive in ArcSite upload their
 * photos with their own Google account (the google-drive Edge Function), so Drive's history shows
 * their name; ArcSite then calls recordPhotos here just to write the links into the sheet. Anyone
 * else's photos are uploaded by this script (logPhotos), with their name in the file's
 * description. Either way column G, "Logged by", records who saved them last.
 *
 * Expects two tabs on this spreadsheet:
 *   "Joint Packs": columns Building, Asset, Joint Pack #, Top, Side, Bottom, Logged by
 *   "Settings":    column A, a "Joint Pack Assets" header, then one asset name per row
 */

const JOINT_PACK_SHEET_NAME = 'Joint Packs';
const SETTINGS_SHEET_NAME = 'Settings';
const SIDE_COLUMNS = { Top: 4, Side: 5, Bottom: 6 };
const LOGGED_BY_COLUMN = 7;

function doGet(e) {
  try {
    const action = e.parameter.action;
    if (action === 'getJointPackData') return respond({ status: 'ok', ...getJointPackData() });
    return respond({ status: 'error', error: 'Unknown action: ' + action });
  } catch (err) {
    return respond({ status: 'error', error: String(err && err.message ? err.message : err) });
  }
}

function doPost(e) {
  try {
    const body = JSON.parse(e.postData.contents);
    if (body.action === 'logPhotos') return respond(logPhotos(body));
    if (body.action === 'recordPhotos') return respond(recordPhotos(body));
    return respond({ status: 'error', error: 'Unknown action: ' + body.action });
  } catch (err) {
    return respond({ status: 'error', error: String(err && err.message ? err.message : err) });
  }
}

function respond(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/** Everything the Joint Packs page needs in one round trip. */
function getJointPackData() {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(JOINT_PACK_SHEET_NAME);
  const values = sheet.getDataRange().getValues();
  const rows = [];
  for (let i = 1; i < values.length; i++) {
    const [building, asset, jpNumber, top, side, bottom] = values[i];
    if (!building && !asset && !jpNumber) continue;
    rows.push({
      row: i + 1,
      building: String(building || '').trim(),
      asset: String(asset || '').trim(),
      jointPackNumber: String(jpNumber || '').trim(),
      topUrl: String(top || '').trim(),
      sideUrl: String(side || '').trim(),
      bottomUrl: String(bottom || '').trim(),
    });
  }

  const settingsSheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SETTINGS_SHEET_NAME);
  const lastRow = settingsSheet.getLastRow();
  const assetValues = lastRow >= 2 ? settingsSheet.getRange(2, 1, lastRow - 1, 1).getValues() : [];
  const assets = assetValues.map((r) => String(r[0] || '').trim()).filter(Boolean);

  return { rows, assets };
}

/**
 * body: { building, asset, jointPackNumber, folderId, loggedBy, photos: [{ side: 'Top'|'Side'|'Bottom', base64 }] }
 * Saves each photo in the asset's folder (named "Building - Asset - Joint Pack # - Side.jpg"),
 * writes its view URL into the matching Top/Side/Bottom cell, and appends a new row first if this
 * Building/Asset/Joint Pack # combination isn't in the sheet yet. Retaking a side replaces that
 * side's earlier photo in the folder (the old file goes to the Drive trash).
 */
function logPhotos(body) {
  const building = String(body.building || '').trim();
  const asset = String(body.asset || '').trim();
  const jpNumber = String(body.jointPackNumber || '').trim();
  const folderId = String(body.folderId || '').trim();
  const photos = body.photos || [];

  if (!building || !asset || !jpNumber) throw new Error('building, asset, and jointPackNumber are required.');
  if (!folderId) throw new Error('No Drive destination folder is set. Add one in ArcSite → Joint Packs → Module settings.');
  if (!photos.length) throw new Error('No photos included.');

  let photosFolder;
  try {
    photosFolder = DriveApp.getFolderById(folderId);
  } catch (err) {
    throw new Error('Could not open Drive folder "' + folderId + '". Check the folder ID in ArcSite → Joint Packs → Module settings, and that this script\'s account can edit that folder.');
  }

  const groupName = jointPackGroupName(building, asset, jpNumber);
  const groupFolder = getOrCreateSubfolder(photosFolder, assetFolderName(asset));

  const loggedBy = String(body.loggedBy || '').trim();
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(JOINT_PACK_SHEET_NAME);
  const rowIndex = rowFor(sheet, building, asset, jpNumber);

  const results = [];
  photos.forEach((p) => {
    const side = String(p.side || '').trim();
    const col = SIDE_COLUMNS[side];
    if (!col) throw new Error('Unknown side: ' + side);

    const fileName = groupName + ' - ' + side + '.jpg';
    const earlier = groupFolder.getFilesByName(fileName);
    while (earlier.hasNext()) {
      // A photo someone uploaded with their own account may not be this account's to trash.
      try {
        earlier.next().setTrashed(true);
      } catch (err) {
        /* leave it; the sheet points at the new photo */
      }
    }

    const bytes = Utilities.base64Decode(stripDataUrlPrefix(String(p.base64 || '')));
    const file = groupFolder.createFile(Utilities.newBlob(bytes, 'image/jpeg', fileName));
    if (loggedBy) file.setDescription('Joint pack photo taken by ' + loggedBy + ' in ArcSite.');
    const url = 'https://drive.google.com/file/d/' + file.getId() + '/view';

    sheet.getRange(rowIndex, col).setValue(url);
    results.push({ side, url });
  });
  setLoggedBy(sheet, rowIndex, loggedBy);

  return { status: 'ok', row: rowIndex, folderUrl: groupFolder.getUrl(), results };
}

/**
 * body: { building, asset, jointPackNumber, loggedBy, photos: [{ side: 'Top'|'Side'|'Bottom', url }] }
 * For photos ArcSite already uploaded to Drive with the photographer's own Google account: writes
 * each link into the matching Top/Side/Bottom cell (adding the row if needed) and who logged it.
 */
function recordPhotos(body) {
  const building = String(body.building || '').trim();
  const asset = String(body.asset || '').trim();
  const jpNumber = String(body.jointPackNumber || '').trim();
  const photos = body.photos || [];
  if (!building || !asset || !jpNumber) throw new Error('building, asset, and jointPackNumber are required.');
  if (!photos.length) throw new Error('No photos included.');

  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(JOINT_PACK_SHEET_NAME);
  const rowIndex = rowFor(sheet, building, asset, jpNumber);
  const results = [];
  photos.forEach((p) => {
    const side = String(p.side || '').trim();
    const col = SIDE_COLUMNS[side];
    const url = String(p.url || '').trim();
    if (!col) throw new Error('Unknown side: ' + side);
    if (!/^https:\/\/drive\.google\.com\//.test(url)) throw new Error('Not a Google Drive link: ' + url);
    sheet.getRange(rowIndex, col).setValue(url);
    results.push({ side, url });
  });
  setLoggedBy(sheet, rowIndex, String(body.loggedBy || '').trim());
  return { status: 'ok', row: rowIndex, results };
}

/** The sheet row for this joint pack, appended if it isn't there yet. A script lock stops two
 * saves for a new joint pack at the same moment from adding it twice. */
function rowFor(sheet, building, asset, jpNumber) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    let rowIndex = findRow(sheet, building, asset, jpNumber);
    if (!rowIndex) {
      sheet.appendRow([building, asset, jpNumber, '', '', '']);
      rowIndex = sheet.getLastRow();
    }
    return rowIndex;
  } finally {
    lock.releaseLock();
  }
}

/** Column G, "Logged by": who last saved photos for this joint pack, and when. */
function setLoggedBy(sheet, rowIndex, loggedBy) {
  if (!loggedBy) return;
  const header = sheet.getRange(1, LOGGED_BY_COLUMN);
  if (!String(header.getValue() || '').trim()) header.setValue('Logged by');
  const stamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm');
  sheet.getRange(rowIndex, LOGGED_BY_COLUMN).setValue(loggedBy + ' · ' + stamp);
}

/** "Building - Asset - Joint Pack #", with characters Drive names shouldn't contain replaced. */
function jointPackGroupName(building, asset, jpNumber) {
  return [building, asset, jpNumber]
    .map((s) => String(s || '').trim())
    .join(' - ')
    .replace(/[\\/:*?"<>|]/g, '-');
}

/** The asset's folder name, with characters Drive names shouldn't contain replaced. */
function assetFolderName(asset) {
  return String(asset || '').trim().replace(/[\\/:*?"<>|]/g, '-');
}

/**
 * The named folder inside `parent`, created if it doesn't exist yet. A script lock stops two
 * uploads for the same joint pack at the same moment from creating two folders with one name.
 */
function getOrCreateSubfolder(parent, name) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const found = parent.getFoldersByName(name);
    return found.hasNext() ? found.next() : parent.createFolder(name);
  } finally {
    lock.releaseLock();
  }
}

/**
 * One-time tidy-up. Goes through every photo link in the "Joint Packs" tab and moves each photo
 * that isn't already in its asset folder into one, inside the Joint Pack Photos folder. A photo in
 * a per-joint-pack folder ("Building - Asset - Joint Pack #", from an earlier version of this
 * script) moves up into the asset folder beside it, and that folder is trashed once it's empty.
 * Links stay the same. Safe to run again: photos already in the right folder are left alone.
 * Results show in View > Logs (or Execution log).
 */
function moveExistingJointPackPhotos() {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(JOINT_PACK_SHEET_NAME);
  const values = sheet.getDataRange().getValues();
  let moved = 0;
  let alreadyFiled = 0;
  const problems = [];
  const emptied = {};

  for (let i = 1; i < values.length; i++) {
    const [building, asset, jpNumber] = values[i];
    if (!building || !asset || !jpNumber) continue;
    const groupName = jointPackGroupName(building, asset, jpNumber);
    const assetName = assetFolderName(asset);

    Object.keys(SIDE_COLUMNS).forEach((side) => {
      const url = String(values[i][SIDE_COLUMNS[side] - 1] || '').trim();
      if (!url) return;
      const m = /\/d\/([A-Za-z0-9_-]+)/.exec(url) || /[?&]id=([A-Za-z0-9_-]+)/.exec(url);
      if (!m) {
        problems.push('Row ' + (i + 1) + ' ' + side + ': not a Drive file link');
        return;
      }
      try {
        const file = DriveApp.getFileById(m[1]);
        const parents = file.getParents();
        if (!parents.hasNext()) {
          problems.push('Row ' + (i + 1) + ' ' + side + ': file has no folder');
          return;
        }
        const current = parents.next();
        if (current.getName() === assetName) {
          alreadyFiled++;
          return;
        }
        // In an old per-joint-pack folder: the Joint Pack Photos folder is the one above it.
        let root = current;
        if (current.getName() === groupName) {
          const up = current.getParents();
          if (up.hasNext()) root = up.next();
          emptied[current.getId()] = current;
        }
        file.moveTo(getOrCreateSubfolder(root, assetName));
        moved++;
      } catch (err) {
        problems.push('Row ' + (i + 1) + ' ' + side + ': ' + (err && err.message ? err.message : err));
      }
    });
  }

  let removed = 0;
  Object.keys(emptied).forEach((id) => {
    const f = emptied[id];
    if (!f.getFiles().hasNext() && !f.getFolders().hasNext()) {
      f.setTrashed(true);
      removed++;
    }
  });

  Logger.log('Moved ' + moved + ' photo(s) into asset folders. ' + alreadyFiled + ' were already filed. Removed ' + removed + ' empty joint pack folder(s).');
  if (problems.length) Logger.log('Could not move:\n' + problems.join('\n'));
}

function findRow(sheet, building, asset, jpNumber) {
  const values = sheet.getDataRange().getValues();
  for (let i = 1; i < values.length; i++) {
    if (
      String(values[i][0] || '').trim() === building &&
      String(values[i][1] || '').trim() === asset &&
      String(values[i][2] || '').trim() === jpNumber
    ) {
      return i + 1;
    }
  }
  return null;
}

function stripDataUrlPrefix(s) {
  const idx = s.indexOf(',');
  return idx >= 0 && s.slice(0, idx).indexOf('base64') >= 0 ? s.slice(idx + 1) : s;
}
