/**
 * ArcSite: Joint Pack Photo logging.
 *
 * Lives in the "Joint Pack Photo - STY4A" spreadsheet (Extensions > Apps Script) and is deployed as
 * a web app that ArcSite's Joint Packs page calls. Its URL is in ArcSite → Joint Packs → Module
 * settings.
 *
 * Photos are saved in Google Drive under the project's Joint Pack Photos folder (the folder ID in
 * the same module settings), with one folder per joint pack:
 *
 *   Joint Pack Photos/
 *     Building A - SWGR-1A - 3/
 *       Building A - SWGR-1A - 3 - Top.jpg
 *       Building A - SWGR-1A - 3 - Side.jpg
 *       Building A - SWGR-1A - 3 - Bottom.jpg
 *
 * The folder is named "Building - Asset - Joint Pack #", the same as the start of each photo's
 * file name, and is created the first time a photo for that joint pack is saved.
 *
 * Updating the deployed script:
 *   1. Paste this whole file over Code.gs and save.
 *   2. Deploy > Manage deployments > edit (pencil) the existing deployment > Version: New version >
 *      Deploy. This keeps the same /exec URL, so nothing changes in ArcSite.
 *   3. Once only: select moveExistingJointPackPhotos in the toolbar and click Run. It moves the
 *      photos already logged in the sheet into their joint pack folders. Moving a Drive file
 *      keeps its link, so the links in the sheet keep working. It is safe to run again.
 *
 * Expects two tabs on this spreadsheet:
 *   "Joint Packs": columns Building, Asset, Joint Pack #, Top, Side, Bottom
 *   "Settings":    column A, a "Joint Pack Assets" header, then one asset name per row
 */

const JOINT_PACK_SHEET_NAME = 'Joint Packs';
const SETTINGS_SHEET_NAME = 'Settings';
const SIDE_COLUMNS = { Top: 4, Side: 5, Bottom: 6 };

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
 * body: { building, asset, jointPackNumber, folderId, photos: [{ side: 'Top'|'Side'|'Bottom', base64 }] }
 * Saves each photo in the joint pack's own folder (named "Building - Asset - Joint Pack # - Side.jpg"),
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
  const groupFolder = getOrCreateSubfolder(photosFolder, groupName);

  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(JOINT_PACK_SHEET_NAME);
  let rowIndex = findRow(sheet, building, asset, jpNumber);
  if (!rowIndex) {
    sheet.appendRow([building, asset, jpNumber, '', '', '']);
    rowIndex = sheet.getLastRow();
  }

  const results = [];
  photos.forEach((p) => {
    const side = String(p.side || '').trim();
    const col = SIDE_COLUMNS[side];
    if (!col) throw new Error('Unknown side: ' + side);

    const fileName = groupName + ' - ' + side + '.jpg';
    const earlier = groupFolder.getFilesByName(fileName);
    while (earlier.hasNext()) earlier.next().setTrashed(true);

    const bytes = Utilities.base64Decode(stripDataUrlPrefix(String(p.base64 || '')));
    const file = groupFolder.createFile(Utilities.newBlob(bytes, 'image/jpeg', fileName));
    const url = 'https://drive.google.com/file/d/' + file.getId() + '/view';

    sheet.getRange(rowIndex, col).setValue(url);
    results.push({ side, url });
  });

  return { status: 'ok', row: rowIndex, folderUrl: groupFolder.getUrl(), results };
}

/** "Building - Asset - Joint Pack #", with characters Drive names shouldn't contain replaced. */
function jointPackGroupName(building, asset, jpNumber) {
  return [building, asset, jpNumber]
    .map((s) => String(s || '').trim())
    .join(' - ')
    .replace(/[\\/:*?"<>|]/g, '-');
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
 * that isn't already in its joint pack folder into one, created next to where the photo is now
 * (inside the Joint Pack Photos folder). Links stay the same. Safe to run again: photos already
 * in the right folder are left alone. Results show in View > Logs (or Execution log).
 */
function moveExistingJointPackPhotos() {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(JOINT_PACK_SHEET_NAME);
  const values = sheet.getDataRange().getValues();
  let moved = 0;
  let alreadyFiled = 0;
  const problems = [];

  for (let i = 1; i < values.length; i++) {
    const [building, asset, jpNumber] = values[i];
    if (!building || !asset || !jpNumber) continue;
    const groupName = jointPackGroupName(building, asset, jpNumber);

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
        if (current.getName() === groupName) {
          alreadyFiled++;
          return;
        }
        file.moveTo(getOrCreateSubfolder(current, groupName));
        moved++;
      } catch (err) {
        problems.push('Row ' + (i + 1) + ' ' + side + ': ' + (err && err.message ? err.message : err));
      }
    });
  }

  Logger.log('Moved ' + moved + ' photo(s) into joint pack folders. ' + alreadyFiled + ' were already filed.');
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
