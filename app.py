from flask import Flask, request, jsonify
from flask_cors import CORS
from werkzeug.security import generate_password_hash, check_password_hash
import uuid
import datetime

app = Flask(__name__)
CORS(app)

# In-memory data stores for demonstration purposes
users = {}
sessions = {}
rides = {}
messages = {}

def validate_registration_data(data):
    required_fields = {"username", "password", "role"}
    if not all(field in data for field in required_fields):
        return False, "Missing required registration fields."
    if data["role"] not in {"driver", "rider"}:
        return False, "Role must be either 'driver' or 'rider'."
    if len(data["password"]) < 6:
        return False, "Password must be at least 6 characters long."
    return True, ""

def validate_login_data(data):
    required_fields = {"username", "password"}
    if not all(field in data for field in required_fields):
        return False, "Missing username or password."
    return True, ""

def validate_ride_request_data(data):
    required_fields = {"user_id", "origin", "destination", "time"}
    if not all(field in data for field in required_fields):
        return False, "Missing required ride request fields."
    return True, ""

def validate_message_data(data):
    required_fields = {"sender_id", "receiver_id", "ride_id", "message"}
    if not all(field in data for field in required_fields):
        return False, "Missing required message fields."
    return True, ""

@app.route("/", methods=["GET"])
def index():
    return jsonify({
        "message": "Welcome to the Carpool Mobile Application API",
        "version": "1.0",
        "status": "running"
    })

@app.route("/api/register", methods=["POST"])
def register():
    data = request.get_json()
    valid, msg = validate_registration_data(data)
    if not valid:
        return jsonify({"error": msg}), 400

    username = data["username"].lower()
    if username in users:
        return jsonify({"error": "Username already exists."}), 409

    user_id = str(uuid.uuid4())
    hashed_password = generate_password_hash(data["password"])
    users[username] = {
        "id": user_id,
        "username": username,
        "password_hash": hashed_password,
        "role": data["role"],
        "created_at": datetime.datetime.utcnow().isoformat()
    }
    return jsonify({"message": "User registered successfully.", "user_id": user_id}), 201

@app.route("/api/login", methods=["POST"])
def login():
    data = request.get_json()
    valid, msg = validate_login_data(data)
    if not valid:
        return jsonify({"error": msg}), 400

    username = data["username"].lower()
    user = users.get(username)
    if not user or not check_password_hash(user["password_hash"], data["password"]):
        return jsonify({"error": "Invalid username or password."}), 401

    session_token = str(uuid.uuid4())
    sessions[session_token] = {
        "user_id": user["id"],
        "username": username,
        "created_at": datetime.datetime.utcnow().isoformat()
    }
    return jsonify({"message": "Login successful.", "session_token": session_token})

@app.route("/api/ride/request", methods=["POST"])
def request_ride():
    data = request.get_json()
    valid, msg = validate_ride_request_data(data)
    if not valid:
        return jsonify({"error": msg}), 400

    user_id = data["user_id"]
    if user_id not in {u["id"] for u in users.values()}:
        return jsonify({"error": "Invalid user ID."}), 404

    ride_id = str(uuid.uuid4())
    ride = {
        "id": ride_id,
        "user_id": user_id,
        "origin": data["origin"],
        "destination": data["destination"],
        "time": data["time"],
        "status": "requested",
        "created_at": datetime.datetime.utcnow().isoformat()
    }
    rides[ride_id] = ride
    return jsonify({"message": "Ride requested successfully.", "ride_id": ride_id}), 201

@app.route("/api/messages/send", methods=["POST"])
def send_message():
    data = request.get_json()
    valid, msg = validate_message_data(data)
    if not valid:
        return jsonify({"error": msg}), 400

    sender_id = data["sender_id"]
    receiver_id = data["receiver_id"]
    ride_id = data["ride_id"]

    if sender_id not in {u["id"] for u in users.values()}:
        return jsonify({"error": "Invalid sender ID."}), 404
    if receiver_id not in {u["id"] for u in users.values()}:
        return jsonify({"error": "Invalid receiver ID."}), 404
    if ride_id not in rides:
        return jsonify({"error": "Invalid ride ID."}), 404

    message_id = str(uuid.uuid4())
    message = {
        "id": message_id,
        "sender_id": sender_id,
        "receiver_id": receiver_id,
        "ride_id": ride_id,
        "message": data["message"],
        "timestamp": datetime.datetime.utcnow().isoformat()
    }
    messages.setdefault(ride_id, []).append(message)
    return jsonify({"message": "Message sent successfully.", "message_id": message_id}), 201

@app.route("/api/messages/<ride_id>", methods=["GET"])
def get_messages(ride_id):
    if ride_id not in rides:
        return jsonify({"error": "Invalid ride ID."}), 404
    ride_messages = messages.get(ride_id, [])
    return jsonify({"messages": ride_messages})

if __name__ == "__main__":
    app.run(host="0.0.0.0", port=8000)