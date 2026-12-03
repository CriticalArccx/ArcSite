/**
 * ArcLab mailer: sends email from arclab@criticalarccx.com for ArcSite (ARC-323).
 *
 * The seal-decision-email Supabase Edge Function POSTs here with a JSON body:
 *   { secret, to, subject, text, html, replyTo }
 * and this script sends it with GmailApp, as the account that deployed it.
 *
 * Setup (once, signed in to Google as arclab@criticalarccx.com):
 *   1. script.google.com → New project, name it "ArcLab mailer", paste this file in as Code.gs.
 *   2. Project Settings → Script properties → add MAILER_SECRET with a long random value.
 *   3. Deploy → New deployment → type "Web app", Execute as: Me, Who has access: Anyone.
 *      Authorize when asked (it needs permission to send email as arclab@).
 *   4. Copy the web app URL (ends in /exec) and set the function secrets:
 *        supabase secrets set ARCLAB_MAILER_URL=<that URL> ARCLAB_MAILER_SECRET=<same value as step 2>
 *
 * It also runs the Pre-Arc automations (Gmail, Calendar, Drive, Sheets) for the prearc-automations
 * Edge Function; see prearcAction() below. After pasting a new version, Deploy → Manage deployments
 * → edit → New version, and approve the extra Calendar / Drive / Sheets permissions when asked.
 * For Meet links on Pre-Arc meetings, also add the "Google Calendar API" advanced service.
 *
 * "Anyone" access is needed because the Edge Function has no Google sign-in. Every request without
 * the matching secret is refused, and the secret is only stored in Supabase function secrets and
 * in this script's properties, never in the browser.
 */

var SENDER = 'arclab@criticalarccx.com'
var SENDER_NAME = 'ArcSite'

function doPost(e) {
  try {
    var body = JSON.parse((e && e.postData && e.postData.contents) || '{}')
    var expected = PropertiesService.getScriptProperties().getProperty('MAILER_SECRET')
    if (!expected || body.secret !== expected) return reply({ ok: false, error: 'Not authorized.' })

    // Guard against the script being deployed from the wrong account by mistake.
    var me = (Session.getEffectiveUser().getEmail() || '').toLowerCase()
    if (me !== SENDER) return reply({ ok: false, error: 'This mailer is running as ' + (me || 'an unknown account') + ', not ' + SENDER + '.' })

    // Pre-Arc automations (supabase/functions/prearc-automations). No action = the original
    // single-recipient email used by seal-decision-email, unchanged.
    if (body.action) return reply(prearcAction(body))

    var to = String(body.to || '').trim()
    if (!/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(to)) return reply({ ok: false, error: 'Invalid recipient.' })
    var subject = String(body.subject || '').slice(0, 250)
    if (!subject) return reply({ ok: false, error: 'Missing subject.' })

    var options = { name: SENDER_NAME, htmlBody: String(body.html || '') }
    var replyTo = String(body.replyTo || '').trim()
    if (/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(replyTo)) options.replyTo = replyTo

    GmailApp.sendEmail(to, subject, String(body.text || ''), options)
    return reply({ ok: true })
  } catch (err) {
    return reply({ ok: false, error: String((err && err.message) || err) })
  }
}

function reply(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON)
}

// =============================================================================
// Pre-Arc automations. The prearc-automations Edge Function builds every request from the
// stored Pre-Arc data; this side only checks the shape and does the Google call as arclab@.
//
//   { action: 'mail', to: [emails], cc: [emails], subject, text, html }
//   { action: 'calendar', title, description, date: 'YYYY-MM-DD', endDate?, allDay, time?: 'HH:mm',
//     minutes?, guests: [emails], meet?, reminderMinutes?, eventId? }   → { ok, eventId, url }
//   { action: 'calendarDelete', eventId }
//   { action: 'folder', name, parentId?, editors: [emails] }            → { ok, id, url }
//   { action: 'sheet', name, parentId?, templateId?, headers: [..], editors: [emails] } → { ok, id, url }
//
// A Google Meet link is added to timed events only when the Calendar advanced service is enabled
// (Services → + → Google Calendar API, identifier "Calendar"); otherwise the event has no Meet.
// =============================================================================

var EMAIL_RE = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/
var MAX_RECIPIENTS = 100

function emails(list) {
  var out = []
  ;(Array.isArray(list) ? list : []).forEach(function (x) {
    var e = String(x || '').trim().toLowerCase()
    if (EMAIL_RE.test(e) && out.indexOf(e) < 0) out.push(e)
  })
  if (out.length > MAX_RECIPIENTS) throw new Error('Too many recipients.')
  return out
}

function text(v, max) {
  return String(v || '').slice(0, max)
}

function prearcAction(body) {
  switch (body.action) {
    case 'mail':
      return prearcMail(body)
    case 'calendar':
      return prearcCalendar(body)
    case 'calendarDelete':
      return prearcCalendarDelete(body)
    case 'folder':
      return prearcFolder(body)
    case 'sheet':
      return prearcSheet(body)
    default:
      return { ok: false, error: 'Unknown action.' }
  }
}

function prearcMail(body) {
  var to = emails(body.to)
  var cc = emails(body.cc).filter(function (e) { return to.indexOf(e) < 0 })
  if (!to.length) return { ok: false, error: 'No valid recipients.' }
  var subject = text(body.subject, 250)
  if (!subject) return { ok: false, error: 'Missing subject.' }
  var options = { name: SENDER_NAME, htmlBody: String(body.html || '') }
  if (cc.length) options.cc = cc.join(',')
  GmailApp.sendEmail(to.join(','), subject, String(body.text || ''), options)
  return { ok: true }
}

function parseDay(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s || ''))) throw new Error('Invalid date.')
  return Utilities.parseDate(s + ' 00:00', Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm')
}

function prearcCalendar(body) {
  var cal = CalendarApp.getDefaultCalendar()
  var title = text(body.title, 200)
  if (!title) return { ok: false, error: 'Missing title.' }
  var description = text(body.description, 4000)
  var guests = emails(body.guests)
  var allDay = !!body.allDay
  var start = parseDay(body.date)
  var end
  if (allDay) {
    end = body.endDate ? parseDay(body.endDate) : new Date(start.getTime())
    end = new Date(end.getTime() + 24 * 3600 * 1000) // all-day end is exclusive
  } else {
    var time = /^\d{2}:\d{2}$/.test(String(body.time || '')) ? body.time : '10:00'
    start = Utilities.parseDate(body.date + ' ' + time, Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm')
    var minutes = Math.max(15, Math.min(8 * 60, Number(body.minutes) || 60))
    end = new Date(start.getTime() + minutes * 60 * 1000)
  }

  // Update an existing event (milestones move when their dates change).
  if (body.eventId) {
    var existing = null
    try { existing = cal.getEventById(String(body.eventId)) } catch (e) { existing = null }
    if (existing) {
      existing.setTitle(title)
      existing.setDescription(description)
      if (allDay) existing.setAllDayDates(start, end)
      else existing.setTime(start, end)
      var current = existing.getGuestList().map(function (g) { return g.getEmail().toLowerCase() })
      guests.forEach(function (g) { if (current.indexOf(g) < 0) existing.addGuest(g) })
      return { ok: true, eventId: existing.getId() }
    }
  }

  // Timed events get a Meet link when the Calendar advanced service is available.
  if (!allDay && body.meet && typeof Calendar !== 'undefined') {
    var tz = Session.getScriptTimeZone()
    var ev = Calendar.Events.insert(
      {
        summary: title,
        description: description,
        start: { dateTime: Utilities.formatDate(start, tz, "yyyy-MM-dd'T'HH:mm:ssXXX"), timeZone: tz },
        end: { dateTime: Utilities.formatDate(end, tz, "yyyy-MM-dd'T'HH:mm:ssXXX"), timeZone: tz },
        attendees: guests.map(function (g) { return { email: g } }),
        conferenceData: { createRequest: { requestId: Utilities.getUuid(), conferenceSolutionKey: { type: 'hangoutsMeet' } } },
      },
      'primary',
      { conferenceDataVersion: 1, sendUpdates: 'all' }
    )
    return { ok: true, eventId: ev.iCalUID || ev.id, url: ev.htmlLink || '' }
  }

  var opts = { description: description, guests: guests.join(','), sendInvites: true }
  var event = allDay ? cal.createAllDayEvent(title, start, end, opts) : cal.createEvent(title, start, end, opts)
  var rm = Number(body.reminderMinutes)
  if (rm > 0) {
    event.removeAllReminders()
    event.addEmailReminder(Math.min(rm, 40320))
  }
  return { ok: true, eventId: event.getId() }
}

function prearcCalendarDelete(body) {
  try {
    var ev = CalendarApp.getDefaultCalendar().getEventById(String(body.eventId || ''))
    if (ev) ev.deleteEvent()
  } catch (e) {}
  return { ok: true }
}

function targetFolder(parentId) {
  if (parentId && /^[A-Za-z0-9_-]{10,}$/.test(String(parentId))) return DriveApp.getFolderById(String(parentId))
  return DriveApp.getRootFolder()
}

function share(file, editors) {
  editors.forEach(function (e) {
    try { file.addEditor(e) } catch (err) {}
  })
}

function prearcFolder(body) {
  var name = text(body.name, 200)
  if (!name) return { ok: false, error: 'Missing folder name.' }
  var parent = targetFolder(body.parentId)
  var it = parent.getFoldersByName(name)
  var folder = it.hasNext() ? it.next() : parent.createFolder(name)
  share(folder, emails(body.editors))
  return { ok: true, id: folder.getId(), url: folder.getUrl() }
}

function prearcSheet(body) {
  var name = text(body.name, 200)
  if (!name) return { ok: false, error: 'Missing sheet name.' }
  var parent = targetFolder(body.parentId)
  var file
  if (body.templateId && /^[A-Za-z0-9_-]{10,}$/.test(String(body.templateId))) {
    file = DriveApp.getFileById(String(body.templateId)).makeCopy(name, parent)
  } else {
    var ss = SpreadsheetApp.create(name)
    var headers = (Array.isArray(body.headers) ? body.headers : []).slice(0, 30).map(function (h) { return text(h, 80) })
    if (headers.length) {
      var sh = ss.getSheets()[0]
      sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold')
      sh.setFrozenRows(1)
    }
    file = DriveApp.getFileById(ss.getId())
    file.moveTo(parent)
  }
  share(file, emails(body.editors))
  return { ok: true, id: file.getId(), url: file.getUrl() }
}
