import sys
import io
try:
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
    sys.stderr.reconfigure(encoding='utf-8', errors='replace')
except Exception:
    pass

import os
import re
import json
import mimetypes
import urllib.parse
import threading
from http.server import HTTPServer, BaseHTTPRequestHandler
from socketserver import ThreadingMixIn
import yt_dlp

PORT = int(os.environ.get("PORT", 8080))
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
CACHE_DIR = os.path.join(BASE_DIR, "audio_cache")

if not os.path.exists(CACHE_DIR):
    os.makedirs(CACHE_DIR)

_title_cache = {}
_title_cache_lock = threading.Lock()
_download_locks = {}
_download_locks_lock = threading.Lock()


def clean_title(raw_title):
    if not raw_title:
        return "Bilinmeyen Şarkı"
    title = raw_title.strip()
    title = re.sub(r'[\(\[\{](official|audio|video|lyric|lyrics|hq|hd|4k|320kbps|clip|muzik|müzik|video klip|prod|ft\.?|feat\.?).*?[\)\]\}]', '', title, flags=re.IGNORECASE)
    title = re.sub(r'\b(Official Video|Official Audio|Official Music Video|Lyric Video|Audio|HD|4K|Video Klip)\b', '', title, flags=re.IGNORECASE)
    title = re.sub(r'\s+', ' ', title).strip()
    return title or raw_title


def extract_video_id(url):
    m = re.search(r'(?:v=|youtu\.be/|shorts/)([A-Za-z0-9_-]{11})', url)
    return m.group(1) if m else None


def find_cached_file(video_id):
    if not video_id:
        return None
    for fname in os.listdir(CACHE_DIR):
        if fname.startswith(video_id + ".") and not fname.endswith(".part"):
            return fname
    return None


def get_download_lock(key):
    with _download_locks_lock:
        if key not in _download_locks:
            _download_locks[key] = threading.Lock()
        return _download_locks[key]


def fallback_youtube_search(artist_name):
    """
    Zero-dependency direct YouTube HTML search scraper.
    Guaranteed fallback if yt-dlp is blocked or fails on cloud hosting.
    """
    try:
        import urllib.request
        query = urllib.parse.quote(f"{artist_name} şarkıları")
        url = f"https://www.youtube.com/results?search_query={query}"
        req = urllib.request.Request(
            url,
            headers={
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                'Accept-Language': 'tr-TR,tr;q=0.9,en-US;q=0.8'
            }
        )
        html = urllib.request.urlopen(req, timeout=8).read().decode('utf-8', errors='ignore')

        results = []
        seen_ids = set()

        matches = re.findall(r'"videoId":"([A-Za-z0-9_-]{11})".*?"title":{"runs":\[{"text":"(.*?)"}\]', html)
        lower_artist = artist_name.lower().strip()
        skip_words = ['vlog', 'react', 'reaksiyon', 'parodi', 'röportaj', 'podcast', 'dizi', 'film', 'edit', 'tiktok', 'shorts', 'speed up', 'slowed', '1 saatlik', 'tepki']

        for vid_id, raw_title in matches:
            if vid_id in seen_ids:
                continue
            lower_title = raw_title.lower()
            if any(w in lower_title for w in skip_words):
                continue
            if len(lower_artist) >= 3 and lower_artist not in lower_title:
                continue

            clean_t = clean_title(raw_title)
            if not clean_t:
                continue

            seen_ids.add(vid_id)
            results.append({
                'id': vid_id,
                'title': clean_t,
                'url': f"https://www.youtube.com/watch?v={vid_id}",
                'thumbnail': f"https://i.ytimg.com/vi/{vid_id}/mqdefault.jpg",
                'duration': 180,
                'audioUrl': None
            })
            if len(results) >= 15:
                break

        return results
    except Exception as e:
        print(f"[Fallback Search Error]: {e}")
        return []


class ThreadingHTTPServer(ThreadingMixIn, HTTPServer):
    daemon_threads = True
    allow_reuse_address = True


class Handler(BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        if "favicon" not in self.path:
            print(f"[{self.address_string()}] {format % args}")

    def end_headers(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS, HEAD")
        self.send_header("Access-Control-Allow-Headers", "*")
        super().end_headers()

    def do_OPTIONS(self):
        self.send_response(200)
        self.end_headers()

    def do_HEAD(self):
        raw = self.path
        path_part = raw.split("?", 1)[0]
        req_path = path_part.lstrip("/") or "index.html"
        file_path = os.path.normpath(os.path.join(BASE_DIR, req_path))

        if not file_path.startswith(BASE_DIR):
            self.send_error(403)
            return

        if os.path.exists(file_path) and os.path.isfile(file_path):
            ctype, _ = mimetypes.guess_type(file_path)
            ctype = ctype or "application/octet-stream"
            size = os.path.getsize(file_path)
            self.send_response(200)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(size))
            self.end_headers()
        else:
            self.send_error(404)

    def do_GET(self):
        raw = self.path
        path_part, query_part = (raw.split("?", 1) + [""])[:2]

        if path_part == "/api/search_artist":
            query = urllib.parse.parse_qs(query_part)
            artist = (query.get("name") or [""])[0].strip()
            if not artist:
                self._send_json({"error": "name parameter missing"}, 400)
                return
            try:
                results = self.search_artist_songs(artist)
                self._send_json({"status": "ok", "songs": results})
            except Exception as e:
                print(f"[Artist Search Error] {e}")
                self._send_json({"error": str(e)}, 500)
            return

        if path_part == "/api/check_ready":
            query = urllib.parse.parse_qs(query_part)
            vid_id = (query.get("id") or [""])[0].strip()
            if not vid_id:
                self._send_json({"ready": False, "error": "id missing"})
                return
            cached = find_cached_file(vid_id)
            self._send_json({"ready": bool(cached), "file": cached or ""})
            return

        req_path = path_part.lstrip("/") or "index.html"
        file_path = os.path.normpath(os.path.join(BASE_DIR, req_path))

        if not file_path.startswith(BASE_DIR):
            self.send_error(403)
            return

        if os.path.exists(file_path) and os.path.isfile(file_path):
            ctype, _ = mimetypes.guess_type(file_path)
            ctype = ctype or "application/octet-stream"
            try:
                with open(file_path, "rb") as f:
                    content = f.read()
                self.send_response(200)
                self.send_header("Content-Type", ctype)
                self.send_header("Content-Length", str(len(content)))
                self.end_headers()
                self.wfile.write(content)
            except Exception as e:
                self.send_error(500, str(e))
        else:
            self.send_error(404)

    def _send_json(self, data, status=200):
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def search_artist_songs(self, artist_name):
        """
        Search YouTube for an artist's top official songs using yt-dlp.
        Returns up to 15 songs with metadata.
        """
        query_text = f"{artist_name} şarkıları"
        print(f"[Artist Search] Searching: {query_text}")

        ydl_opts = {
            'quiet': True,
            'no_warnings': True,
            'skip_download': True,
            'extract_flat': True,
            'socket_timeout': 12,
            'nocheckcertificate': True,
            'geo_bypass': True,
            'user_agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
            'extractor_args': {'youtube': ['player_client=android,web,tv']},
        }

        skip_words = [
            'live', 'canlı', 'vlog', 'interview', 'röportaj', 'mix', 'compilation',
            'react', 'reaksiyon', 'parodi', 'parody', 'kamera arkası', 'behind the scenes',
            'trailer', 'fragman', 'podcast', 'dizi', 'film', 'edit', 'tiktok', 'shorts',
            'speed up', 'slowed', 'nightcore', 'karaoke', 'enstrümantal', 'instrumental',
            '1 saatlik', '1 hour', 'loop', 'bass boosted', 'tepki', 'reaction'
        ]

        results = []
        seen_ids = set()

        try:
            search_queries = [
                f"ytsearch30:{artist_name} şarkıları",
                f"ytsearch30:{artist_name} official audio",
                f"ytsearch30:{artist_name}"
            ]

            with yt_dlp.YoutubeDL(ydl_opts) as ydl:
                entries = []
                for q in search_queries:
                    try:
                        info = ydl.extract_info(q, download=False)
                        res_entries = (info.get('entries') or []) if info else []
                        entries.extend(res_entries)
                        if len(entries) >= 10:
                            break
                    except Exception as e:
                        print(f"[Search query error] {q}: {e}")

                lower_artist = artist_name.lower().strip()

                for entry in entries:
                    if not entry:
                        continue
                    vid_id = entry.get('id')
                    if not vid_id or vid_id in seen_ids:
                        continue

                    raw_title = entry.get('title', '')
                    uploader = (entry.get('uploader') or entry.get('channel') or '').lower()
                    duration = entry.get('duration', 0)
                    lower_title = raw_title.lower()

                    if duration and (duration < 35 or duration > 720):
                        continue

                    if any(w in lower_title for w in skip_words):
                        continue

                    is_topic = "topic" in uploader or "official" in uploader
                    has_artist_in_title = lower_artist in lower_title or lower_artist in uploader

                    if len(lower_artist) >= 3 and not (has_artist_in_title or is_topic):
                        continue

                    title = clean_title(raw_title)
                    if not title:
                        continue

                    seen_ids.add(vid_id)
                    results.append({
                        'id': vid_id,
                        'title': title,
                        'url': f"https://www.youtube.com/watch?v={vid_id}",
                        'thumbnail': entry.get('thumbnail') or f"https://i.ytimg.com/vi/{vid_id}/mqdefault.jpg",
                        'duration': duration,
                        'audioUrl': None
                    })

                    if len(results) >= 15:
                        break
        except Exception as err:
            print(f"[yt-dlp Error] {err}, using HTML scraper fallback...")

        if not results:
            print("[Search] Running HTML scraper fallback...")
            results = fallback_youtube_search(artist_name)

        if not results:
            raise Exception(f"'{artist_name}' için şarkı bulunamadı. Lütfen ismi kontrol edip tekrar dene.")

        print(f"[Artist Search] Found {len(results)} songs for '{artist_name}'")
        return results


if __name__ == "__main__":
    httpd = ThreadingHTTPServer(("", PORT), Handler)
    print(f"[Muzik Quiz] Sunucu basladi: http://localhost:{PORT}")
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nSunucu durduruldu.")
