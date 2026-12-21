"""Pages: the dashboard, a React app built from web/ into static/app (npm run build)."""
import os

from flask import Blueprint, abort, jsonify, send_from_directory

from .. import config

bp = Blueprint("web", __name__)


@bp.route("/favicon.ico")
def favicon():
    """Browsers ask for /favicon.ico by default; serve the same Cytron icon as the <link> tag."""
    response = send_from_directory(config.APP_DIR, "favicon.png", mimetype="image/png")
    response.cache_control.max_age = 86400
    return response


@bp.route("/")
@bp.route("/<path:path>")
def app_page(path=""):
    """Serve the React build. Unknown paths get index.html so client-side routes work on reload."""
    if path == "api" or path.startswith("api/"):
        return jsonify(error="not found"), 404  # an API typo should not get the HTML page
    if not os.path.isfile(os.path.join(config.APP_DIR, "index.html")):
        abort(404, description="The dashboard is not built. Run `npm ci && npm run build` in web/.")
    if path and os.path.isfile(os.path.join(config.APP_DIR, path)):
        response = send_from_directory(config.APP_DIR, path)
        if path.startswith("assets/"):  # file names carry a content hash
            response.cache_control.max_age = 31536000
            response.cache_control.immutable = True
        return response
    if path.startswith("assets/"):
        abort(404)
    response = send_from_directory(config.APP_DIR, "index.html")
    response.cache_control.no_cache = True
    return response
