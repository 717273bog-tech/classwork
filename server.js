const express = require('express');
const http = require('http');
const { WebSocketServer } = require('ws');
const path = require('path');

const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ server });

// Раздаём статические файлы из папки public
app.use(express.static(path.join(__dirname, 'public')));

// Хранилище комнат: roomId -> { players: [ws, ws], host: ws }
const rooms = new Map();

// Генерация короткого ID комнаты
function generateRoomId() {
    return 'dl8-' + Math.random().toString(36).substr(2, 6);
}

// Отправка сообщения клиенту
function send(ws, data) {
    if (ws.readyState === ws.OPEN) {
        ws.send(JSON.stringify(data));
    }
}

wss.on('connection', (ws) => {
    let currentRoom = null;
    let playerRole = null; // 'teacher' или 'student'

    console.log('🔌 Новое подключение');

    ws.on('message', (raw) => {
        let data;
        try {
            data = JSON.parse(raw);
        } catch (e) {
            return;
        }

        // === СОЗДАНИЕ КОМНАТЫ ===
        if (data.type === 'create') {
            const roomId = generateRoomId();
            rooms.set(roomId, { players: [ws], host: ws });
            currentRoom = roomId;
            playerRole = 'teacher';
            ws.roomId = roomId;
            ws.role = 'teacher';
            
            send(ws, { 
                type: 'created', 
                roomId: roomId,
                role: 'teacher'
            });
            console.log(`🏠 Комната создана: ${roomId}`);
        }
        
        // === ПРИСОЕДИНЕНИЕ К КОМНАТЕ ===
        else if (data.type === 'join') {
            const roomId = data.roomId;
            const room = rooms.get(roomId);
            
            if (!room) {
                send(ws, { type: 'error', message: 'Комната не найдена' });
                return;
            }
            if (room.players.length >= 2) {
                send(ws, { type: 'error', message: 'Комната полная' });
                return;
            }
            
            room.players.push(ws);
            currentRoom = roomId;
            playerRole = 'student';
            ws.roomId = roomId;
            ws.role = 'student';
            
            // Сообщаем обоим игрокам
            send(ws, { 
                type: 'joined', 
                roomId: roomId,
                role: 'student'
            });
            
            // Сообщаем хосту о подключении
            const host = room.host;
            send(host, { type: 'player_joined' });
            
            console.log(`👥 Игрок присоединился к ${roomId}`);
        }
        
        // === ИГРОВЫЕ ДАННЫЕ (пересылаем другому игроку) ===
        else if (data.type === 'state') {
            if (!currentRoom) return;
            const room = rooms.get(currentRoom);
            if (!room) return;
            
            // Пересылаем всем ДРУГИМ игрокам в комнате
            room.players.forEach(player => {
                if (player !== ws) {
                    send(player, { 
                        type: 'remote_state', 
                        state: data.state 
                    });
                }
            });
        }
        
        // === СОБЫТИЯ ИГРЫ (поймал и т.д.) ===
        else if (data.type === 'game_event') {
            if (!currentRoom) return;
            const room = rooms.get(currentRoom);
            if (!room) return;
            
            room.players.forEach(player => {
                if (player !== ws) {
                    send(player, { 
                        type: 'game_event', 
                        event: data.event 
                    });
                }
            });
        }
    });

    ws.on('close', () => {
        console.log('🔌 Отключение');
        if (currentRoom) {
            const room = rooms.get(currentRoom);
            if (room) {
                // Удаляем игрока из комнаты
                room.players = room.players.filter(p => p !== ws);
                
                // Если в комнате никого не осталось — удаляем её
                if (room.players.length === 0) {
                    rooms.delete(currentRoom);
                    console.log(`🗑️ Комната ${currentRoom} удалена`);
                } else {
                    // Сообщаем оставшемуся игроку
                    room.players.forEach(p => {
                        send(p, { type: 'player_left' });
                    });
                }
            }
        }
    });

    ws.on('error', (err) => {
        console.error('❌ Ошибка WebSocket:', err.message);
    });
});

// Автоочистка пустых комнат каждые 5 минут
setInterval(() => {
    rooms.forEach((room, id) => {
        if (room.players.length === 0) {
            rooms.delete(id);
        }
    });
}, 5 * 60 * 1000);

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`🚂 Сервер запущен на порту ${PORT}`);
    console.log(`🌐 Открой в браузере: http://localhost:${PORT}`);
});