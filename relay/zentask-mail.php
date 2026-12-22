<?php
/**
 * Zen Task mail file. Upload it to the zenthoz.com website on Hostinger (public_html/zentask-mail.php).
 *
 * Cloudflare, where Zen Task runs, can't connect to Hostinger's mail servers. So Zen Task sends each email here
 * over HTTPS, and this file hands it to smtp.hostinger.com from your own mailbox. Every request must be signed with
 * the key below and be under 5 minutes old, so nobody else can use it. Nothing is stored on this server.
 *
 * Download this file from Zen Task (Settings > Email): the key is filled in for you. Don't share it.
 */

const MAIL_KEY = '__MAIL_KEY__';
const MAIL_VERSION = '1.0.0';
const SMTP_HOST = 'smtp.hostinger.com';
const SMTP_PORT = 465;
const IMAP_HOST = 'imap.hostinger.com';

ini_set('display_errors', '0');           // PHP warnings must never break the JSON answer
header('Content-Type: application/json');
header('Cache-Control: no-store');

function out($data, $code = 200) { http_response_code($code); echo json_encode($data, JSON_INVALID_UTF8_SUBSTITUTE); exit; }

if ($_SERVER['REQUEST_METHOD'] === 'GET') out(['ok' => true, 'service' => 'zentask-mail', 'version' => MAIL_VERSION]);
if ($_SERVER['REQUEST_METHOD'] !== 'POST') out(['ok' => false, 'error' => 'POST only'], 405);
if (strlen(MAIL_KEY) < 32 || strpos(MAIL_KEY, '__') === 0) out(['ok' => false, 'error' => 'The key is not filled in'], 500);

$raw = file_get_contents('php://input');
$ts = $_SERVER['HTTP_X_ZENTASK_TIMESTAMP'] ?? '';
$sig = $_SERVER['HTTP_X_ZENTASK_SIGNATURE'] ?? '';
if (!ctype_digit($ts) || abs(time() - intval($ts)) > 300) out(['ok' => false, 'error' => 'Request expired or clock mismatch'], 401);
if (!hash_equals(hash_hmac('sha256', $ts . '.' . $raw, MAIL_KEY), $sig)) out(['ok' => false, 'error' => 'Bad signature'], 401);

$req = json_decode($raw, true);
if (!is_array($req)) out(['ok' => false, 'error' => 'Bad JSON'], 400);
$user = $req['from']['email'] ?? '';
$pass = $req['password'] ?? '';
if (!filter_var($user, FILTER_VALIDATE_EMAIL) || $pass === '') out(['ok' => false, 'error' => 'Missing mailbox or password'], 400);

/* Used only to keep a copy in the mailbox's own Sent folder */
class Imap {
  private $s; private $n = 0;
  function __construct($host, $user, $pass) {
    $ctx = stream_context_create(['ssl' => ['verify_peer' => true, 'verify_peer_name' => true, 'SNI_enabled' => true]]);
    $this->s = @stream_socket_client("ssl://$host:993", $errno, $errstr, 20, STREAM_CLIENT_CONNECT, $ctx);
    if (!$this->s) throw new Exception("Cannot connect to $host:993 ($errstr)", 1);
    stream_set_timeout($this->s, 40);
    fgets($this->s, 4096); // greeting
    $q = function ($v) { return '"' . str_replace(['\\', '"'], ['\\\\', '\\"'], $v) . '"'; };
    $r = $this->cmd('LOGIN ' . $q($user) . ' ' . $q($pass));
    if (!$r['ok']) throw new Exception('Login failed for ' . $user, 535);
  }
  /** Runs one command; returns untagged lines and any literal blocks ({n} data) in order */
  function cmd($c) {
    $tag = 'A' . (++$this->n);
    fwrite($this->s, "$tag $c\r\n");
    $lines = []; $literals = [];
    while (($line = fgets($this->s, 65536)) !== false) {
      while (preg_match('/\{(\d+)\}\r\n$/', $line, $m)) {           // literal follows
        $len = intval($m[1]); $data = '';
        while (strlen($data) < $len && !feof($this->s)) { $chunk = fread($this->s, min(65536, $len - strlen($data))); if ($chunk === false || $chunk === '') break; $data .= $chunk; }
        $literals[] = $data;
        $line = rtrim($line) . ' {LITERAL} ' . rtrim(fgets($this->s, 65536)) . "\r\n";
      }
      if (strpos($line, "$tag ") === 0) return ['ok' => strpos($line, "$tag OK") === 0, 'status' => trim($line), 'lines' => $lines, 'literals' => $literals];
      $lines[] = rtrim($line);
    }
    throw new Exception('Mail server closed the connection', 1);
  }
  /** Every Sent folder of the mailbox, the one flagged \Sent first (phones and mail apps sometimes make their own) */
  function sentFolders() {
    $main = []; $other = [];
    $list = $this->cmd('LIST "" "*"');
    foreach ($list['lines'] as $l) {
      if (!preg_match('/^\* LIST \(([^)]*)\) (?:"[^"]*"|NIL) (?:"([^"]+)"|(\S+))$/i', trim($l), $m)) continue;
      $name = ($m[2] ?? '') !== '' ? $m[2] : ($m[3] ?? '');
      if ($name === '' || stripos($m[1], '\\Noselect') !== false) continue;
      if (preg_match('/\\\\Sent\b/i', $m[1])) $main[] = $name;
      elseif (preg_match('/^(?:INBOX[.\/])?Sent(?: Items| Messages| Mail)?$/i', $name)) $other[] = $name;
    }
    return array_values(array_unique(array_merge($main, $other)));
  }
  /** Saves a message in a folder, already marked as read */
  function append($folder, $message) {
    $tag = 'A' . (++$this->n);
    fwrite($this->s, $tag . ' APPEND "' . $folder . '" (\\Seen) {' . strlen($message) . "}\r\n");
    $line = fgets($this->s, 65536);
    if ($line === false || $line[0] !== '+') throw new Exception('Could not save to ' . $folder . ': ' . trim((string)$line), 1);
    for ($done = 0, $len = strlen($message); $done < $len; $done += $w) { $w = fwrite($this->s, substr($message, $done)); if (!$w) throw new Exception('Connection lost while saving', 1); }
    fwrite($this->s, "\r\n");
    while (($line = fgets($this->s, 65536)) !== false) if (strpos($line, "$tag ") === 0) return strpos($line, "$tag OK") === 0;
    return false;
  }
  function quit() { try { $this->cmd('LOGOUT'); } catch (Exception $e) {} fclose($this->s); }
}

/* Minimal SMTP client */
class Smtp {
  private $s;
  public $log = [];
  function __construct($host, $port) {
    $ctx = stream_context_create(['ssl' => ['verify_peer' => true, 'verify_peer_name' => true, 'SNI_enabled' => true]]);
    $target = ($port === 465 ? 'ssl://' : 'tcp://') . $host . ':' . $port;
    $this->s = @stream_socket_client($target, $errno, $errstr, 20, STREAM_CLIENT_CONNECT, $ctx);
    if (!$this->s) throw new Exception("Cannot connect to $host:$port ($errstr)", 1);
    stream_set_timeout($this->s, 30);
    $this->expect(220);
    $this->cmd('EHLO ' . (gethostname() ?: 'zentask-mail'), 250);
    if ($port === 587) {
      $this->cmd('STARTTLS', 220);
      if (!stream_socket_enable_crypto($this->s, true, STREAM_CRYPTO_METHOD_TLSv1_2_CLIENT | STREAM_CRYPTO_METHOD_TLSv1_3_CLIENT)) throw new Exception('TLS failed', 1);
      $this->cmd('EHLO ' . (gethostname() ?: 'zentask-mail'), 250);
    }
  }
  function read() {
    $data = '';
    while (($line = fgets($this->s, 1024)) !== false) { $data .= $line; if (strlen($line) < 4 || $line[3] === ' ') break; }
    if ($data === '') throw new Exception('Mail server closed the connection', 1);
    return $data;
  }
  function expect($code) {
    $r = $this->read();
    if (intval(substr($r, 0, 3)) !== $code) throw new Exception(trim($r), intval(substr($r, 0, 3)));
    return $r;
  }
  function cmd($line, $code) { fwrite($this->s, $line . "\r\n"); return $this->expect($code); }
  function auth($user, $pass) {
    $this->cmd('AUTH LOGIN', 334);
    $this->cmd(base64_encode($user), 334);
    try { $this->cmd(base64_encode($pass), 235); }
    catch (Exception $e) { throw new Exception('Login failed for ' . $user . ': ' . $e->getMessage(), 535); }
  }
  function send($from, $rcpts, $data) {
    $this->cmd("MAIL FROM:<$from>", 250);
    foreach ($rcpts as $r) $this->cmd("RCPT TO:<$r>", 250);
    $this->cmd('DATA', 354);
    $data = preg_replace('/^\./m', '..', str_replace(["\r\n", "\r"], "\n", $data));
    fwrite($this->s, str_replace("\n", "\r\n", $data) . "\r\n.\r\n");
    return $this->expect(250);
  }
  function quit() { try { fwrite($this->s, "QUIT\r\n"); } catch (Exception $e) {} fclose($this->s); }
}

function clean($s) { return trim(str_replace(["\r", "\n"], ' ', (string)$s)); }
function hdr($s) {
  if (!preg_match('/[^\x20-\x7e]/', $s)) return $s;
  // Long non-English text is split into short encoded parts, without cutting a character in half
  preg_match_all('/.{1,14}/us', $s, $m);
  return implode("\n ", array_map(function ($p) { return '=?UTF-8?B?' . base64_encode($p) . '?='; }, $m[0] ?: [$s]));
}
function addr($name, $email) { $name = str_replace(['"', '\\'], '', clean($name)); if ($name === '') return "<$email>"; return (preg_match('/[^\x20-\x7e]/', $name) ? hdr($name) : '"' . $name . '"') . " <$email>"; }
function emails($list) {
  $out = [];
  foreach ((array)$list as $e) { if (!filter_var($e, FILTER_VALIDATE_EMAIL)) throw new Exception('Invalid address: ' . clean($e), 400); $out[] = $e; }
  return array_values(array_unique($out));
}
function part($type, $data, $extra = '') { return "Content-Type: $type\nContent-Transfer-Encoding: base64\n$extra\n" . chunk_split(base64_encode($data), 76, "\n"); }

$handedOver = false;   // true once the message itself is being transferred
try {
  $to = []; $cc = [];
  if (($req['action'] ?? '') === 'send') {
    $to = emails($req['to'] ?? []); $cc = emails($req['cc'] ?? []);
    if (!$to) throw new Exception('No recipient', 400);
  }
  $smtp = new Smtp(SMTP_HOST, SMTP_PORT);
  $smtp->auth($user, $pass);
  if (($req['action'] ?? '') !== 'send') { $smtp->quit(); out(['ok' => true, 'message' => "Signed in to $user."]); }

  $messageId = '<' . bin2hex(random_bytes(12)) . '@' . substr(strrchr($user, '@'), 1) . '>';
  $alt = 'alt-' . bin2hex(random_bytes(8));
  $mix = 'mix-' . bin2hex(random_bytes(8));
  $headers = ['From: ' . addr($req['from']['name'] ?? '', $user), 'To: ' . implode(",\n ", $to)];
  if ($cc) $headers[] = 'Cc: ' . implode(",\n ", $cc);
  $reply = $req['reply_to'] ?? '';
  if (filter_var($reply, FILTER_VALIDATE_EMAIL) && strcasecmp($reply, $user) !== 0) $headers[] = 'Reply-To: ' . $reply;
  $headers[] = 'Subject: ' . hdr(clean($req['subject'] ?? ''));
  $headers[] = 'Date: ' . date('r');
  $headers[] = 'Message-ID: ' . $messageId;
  $headers[] = 'MIME-Version: 1.0';

  $body = "--$alt\n" . part('text/plain; charset=UTF-8', (string)($req['text'] ?? ''))
        . "--$alt\n" . part('text/html; charset=UTF-8', (string)($req['html'] ?? '')) . "--$alt--\n";
  $altType = 'multipart/alternative; boundary="' . $alt . '"';
  $files = $req['attachments'] ?? [];
  if ($files) {
    $body = "--$mix\nContent-Type: $altType\n\n$body";
    foreach ($files as $f) {
      $data = base64_decode((string)($f['content'] ?? ''), true);
      if ($data === false || $data === '') throw new Exception('The attachment could not be read', 400);
      $name = preg_replace('/[^A-Za-z0-9._ -]/', '_', (string)($f['filename'] ?? 'document.pdf'));
      $type = preg_match('#^[a-z0-9.+-]+/[a-z0-9.+-]+$#i', (string)($f['type'] ?? '')) ? $f['type'] : 'application/octet-stream';
      $body .= "--$mix\n" . part("$type; name=\"$name\"", $data, "Content-Disposition: attachment; filename=\"$name\"\n");
    }
    $body .= "--$mix--\n";
    $headers[] = 'Content-Type: multipart/mixed; boundary="' . $mix . '"';
  } else {
    $headers[] = 'Content-Type: ' . $altType;
  }
  $message = implode("\n", $headers) . "\n\n" . $body;
  $handedOver = true;
  $smtp->send($user, array_values(array_unique(array_merge($to, $cc))), $message);
  try { $smtp->quit(); } catch (Throwable $e) {}

  // The email has gone out by now, so a problem while saving the copy must never look like a failed send.
  $saved = false;
  try {
    $imap = new Imap(IMAP_HOST, $user, $pass);
    $folders = $imap->sentFolders();
    if ($folders) $saved = $imap->append($folders[0], str_replace("\n", "\r\n", $message));
    $imap->quit();
  } catch (Throwable $e) {}
  out(['ok' => true, 'messageId' => $messageId, 'saved' => $saved]);
} catch (Exception $e) {
  // Connection lost while handing the message over: it may or may not have gone out
  out(['ok' => false, 'error' => $e->getMessage(), 'unsure' => $handedOver && $e->getCode() === 1]);
}
