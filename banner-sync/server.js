const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const path = require('path');
const multer = require('multer');
const fs = require('fs');
const { createCanvas } = require('canvas');

const app = express();
const server = http.createServer(app);
const io = socketIo(server);

// Tạo các thư mục
const uploadsDir = path.join(__dirname, 'uploads');
const thumbnailsDir = path.join(__dirname, 'thumbnails');
const audioDir = path.join(__dirname, 'audio');
if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });
if (!fs.existsSync(thumbnailsDir)) fs.mkdirSync(thumbnailsDir, { recursive: true });
if (!fs.existsSync(audioDir)) fs.mkdirSync(audioDir, { recursive: true });

// Cấu hình Multer cho video
const videoStorage = multer.diskStorage({
    destination: (req, file, cb) => {
        cb(null, 'uploads/');
    },
    filename: (req, file, cb) => {
        let originalName;
        try {
            originalName = Buffer.from(file.originalname, 'binary').toString('utf8');
        } catch (e) {
            originalName = file.originalname;
        }
        
        const timestamp = Date.now();
        const random = Math.round(Math.random() * 1E9);
        const extension = path.extname(originalName) || '.mp4';
        const safeName = `${timestamp}-${random}${extension}`;
        
        req.originalFileName = originalName;
        cb(null, safeName);
    }
});

// Cấu hình Multer cho audio
const audioStorage = multer.diskStorage({
    destination: (req, file, cb) => {
        cb(null, 'audio/');
    },
    filename: (req, file, cb) => {
        let originalName;
        try {
            originalName = Buffer.from(file.originalname, 'binary').toString('utf8');
        } catch (e) {
            originalName = file.originalname;
        }
        
        const timestamp = Date.now();
        const random = Math.round(Math.random() * 1E9);
        const extension = path.extname(originalName) || '.mp3';
        const safeName = `${timestamp}-${random}${extension}`;
        
        req.originalAudioName = originalName;
        cb(null, safeName);
    }
});

const uploadVideo = multer({
    storage: videoStorage,
    limits: { fileSize: 100 * 1024 * 1024 },
    fileFilter: (req, file, cb) => {
        if (file.mimetype.startsWith('video/')) {
            cb(null, true);
        } else {
            cb(new Error('Chỉ chấp nhận file video!'), false);
        }
    }
});

const uploadAudio = multer({
    storage: audioStorage,
    limits: { fileSize: 50 * 1024 * 1024 },
    fileFilter: (req, file, cb) => {
        if (file.mimetype.startsWith('audio/')) {
            cb(null, true);
        } else {
            cb(new Error('Chỉ chấp nhận file audio!'), false);
        }
    }
});

// Middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname)));
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));
app.use('/thumbnails', express.static(path.join(__dirname, 'thumbnails')));
app.use('/audio', express.static(path.join(__dirname, 'audio')));

// Store state
const clientGroups = new Map();
const groupStates = new Map();

// Metadata
const metadataFile = path.join(__dirname, 'video-metadata.json');
const audioMetadataFile = path.join(__dirname, 'audio-metadata.json');

function readMetadata() {
    try {
        if (fs.existsSync(metadataFile)) {
            const data = fs.readFileSync(metadataFile, 'utf8');
            return JSON.parse(data);
        }
    } catch (error) {
        console.error('Error reading metadata:', error);
    }
    return {};
}

function writeMetadata(metadata) {
    try {
        fs.writeFileSync(metadataFile, JSON.stringify(metadata, null, 2), 'utf8');
    } catch (error) {
        console.error('Error writing metadata:', error);
    }
}

function readAudioMetadata() {
    try {
        if (fs.existsSync(audioMetadataFile)) {
            const data = fs.readFileSync(audioMetadataFile, 'utf8');
            return JSON.parse(data);
        }
    } catch (error) {
        console.error('Error reading audio metadata:', error);
    }
    return {};
}

function writeAudioMetadata(metadata) {
    try {
        fs.writeFileSync(audioMetadataFile, JSON.stringify(metadata, null, 2), 'utf8');
    } catch (error) {
        console.error('Error writing audio metadata:', error);
    }
}

// Hàm tạo thumbnail đơn giản
function createSimpleThumbnail(thumbnailPath, name, type = 'video') {
    return new Promise((resolve, reject) => {
        try {
            const canvas = createCanvas(320, 180);
            const ctx = canvas.getContext('2d');

            // Tạo gradient background
            const gradient = type === 'video' 
                ? ctx.createLinearGradient(0, 0, 320, 180)
                : ctx.createLinearGradient(0, 0, 320, 180);
            
            if (type === 'video') {
                gradient.addColorStop(0, '#6366f1');
                gradient.addColorStop(1, '#8b5cf6');
            } else {
                gradient.addColorStop(0, '#10b981');
                gradient.addColorStop(1, '#059669');
            }
            
            ctx.fillStyle = gradient;
            ctx.fillRect(0, 0, 320, 180);

            // Thêm icon
            ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
            ctx.font = 'bold 48px Arial';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(type === 'video' ? '🎬' : '🎵', 160, 70);

            // Thêm tên (rút gọn)
            const shortName = name.length > 30 ? name.substring(0, 30) + '...' : name;
            ctx.fillStyle = 'white';
            ctx.font = 'bold 14px Arial';
            ctx.fillText(shortName, 160, 120);

            // Thêm text loại file
            ctx.fillStyle = 'rgba(255, 255, 255, 0.7)';
            ctx.font = '12px Arial';
            ctx.fillText(type === 'video' ? 'VIDEO FILE' : 'AUDIO FILE', 160, 140);

            // Lưu thumbnail
            const buffer = canvas.toBuffer('image/jpeg', { quality: 0.8 });
            fs.writeFileSync(thumbnailPath, buffer);
            
            console.log('Thumbnail created:', thumbnailPath);
            resolve(thumbnailPath);
        } catch (error) {
            console.error('Error creating thumbnail:', error);
            reject(error);
        }
    });
}

// APIs cho Video
app.get('/api/videos', (req, res) => {
    fs.readdir(uploadsDir, (err, files) => {
        if (err) return res.status(500).json({ error: 'Không thể đọc thư mục uploads' });
        
        const metadata = readMetadata();
        const videoFiles = files.filter(file => {
            const ext = path.extname(file).toLowerCase();
            return ['.mp4', '.webm', '.ogg', '.mov', '.avi', '.mkv'].includes(ext);
        }).map(file => {
            const fileMetadata = metadata[file] || {};
            const thumbnailName = path.basename(file, path.extname(file)) + '.jpg';
            const thumbnailPath = path.join(thumbnailsDir, thumbnailName);
            
            if (!fs.existsSync(thumbnailPath) && fileMetadata.originalName) {
                createSimpleThumbnail(thumbnailPath, fileMetadata.originalName, 'video').catch(console.error);
            }
            
            return {
                name: fileMetadata.originalName || file,
                filename: file,
                url: `/uploads/${file}`,
                thumbnail: fs.existsSync(thumbnailPath) ? `/thumbnails/${thumbnailName}` : null,
                uploadTime: fs.statSync(path.join(uploadsDir, file)).birthtime,
                size: fileMetadata.size || 0,
                type: 'video'
            };
        });
        
        res.json(videoFiles);
    });
});

// APIs cho Audio
app.get('/api/audio', (req, res) => {
    fs.readdir(audioDir, (err, files) => {
        if (err) return res.status(500).json({ error: 'Không thể đọc thư mục audio' });
        
        const metadata = readAudioMetadata();
        const audioFiles = files.filter(file => {
            const ext = path.extname(file).toLowerCase();
            return ['.mp3', '.wav', '.ogg', '.m4a', '.aac'].includes(ext);
        }).map(file => {
            const fileMetadata = metadata[file] || {};
            const thumbnailName = 'audio-' + path.basename(file, path.extname(file)) + '.jpg';
            const thumbnailPath = path.join(thumbnailsDir, thumbnailName);
            
            if (!fs.existsSync(thumbnailPath) && fileMetadata.originalName) {
                createSimpleThumbnail(thumbnailPath, fileMetadata.originalName, 'audio').catch(console.error);
            }
            
            return {
                name: fileMetadata.originalName || file,
                filename: file,
                url: `/audio/${file}`,
                thumbnail: fs.existsSync(thumbnailPath) ? `/thumbnails/${thumbnailName}` : null,
                uploadTime: fs.statSync(path.join(audioDir, file)).birthtime,
                size: fileMetadata.size || 0,
                type: 'audio'
            };
        });
        
        res.json(audioFiles);
    });
});

app.post('/api/upload/video', uploadVideo.single('video'), async (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'Không có file được upload' });
    
    const videoUrl = `/uploads/${req.file.filename}`;
    const originalName = req.originalFileName || req.file.originalname;
    
    try {
        // Tạo thumbnail
        const thumbnailName = path.basename(req.file.filename, path.extname(req.file.filename)) + '.jpg';
        const thumbnailPath = path.join(thumbnailsDir, thumbnailName);
        
        await createSimpleThumbnail(thumbnailPath, originalName, 'video');
        
        // Lưu metadata
        const metadata = readMetadata();
        metadata[req.file.filename] = {
            originalName: originalName,
            thumbnail: `/thumbnails/${thumbnailName}`,
            uploadTime: new Date().toISOString(),
            size: req.file.size
        };
        writeMetadata(metadata);
        
        console.log('Video uploaded:', originalName);
        
        res.json({ 
            success: true, 
            filename: req.file.filename, 
            originalName: originalName,
            url: videoUrl,
            thumbnail: `/thumbnails/${thumbnailName}`,
            size: req.file.size,
            type: 'video'
        });
        
    } catch (error) {
        console.error('Upload error:', error);
        res.json({ 
            success: true, 
            filename: req.file.filename, 
            originalName: originalName,
            url: videoUrl,
            thumbnail: null,
            size: req.file.size,
            type: 'video',
            warning: 'Video uploaded but thumbnail generation failed'
        });
    }
});

app.post('/api/upload/audio', uploadAudio.single('audio'), async (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'Không có file được upload' });
    
    const audioUrl = `/audio/${req.file.filename}`;
    const originalName = req.originalAudioName || req.file.originalname;
    
    try {
        // Tạo thumbnail cho audio
        const thumbnailName = 'audio-' + path.basename(req.file.filename, path.extname(req.file.filename)) + '.jpg';
        const thumbnailPath = path.join(thumbnailsDir, thumbnailName);
        
        await createSimpleThumbnail(thumbnailPath, originalName, 'audio');
        
        // Lưu metadata
        const metadata = readAudioMetadata();
        metadata[req.file.filename] = {
            originalName: originalName,
            thumbnail: `/thumbnails/${thumbnailName}`,
            uploadTime: new Date().toISOString(),
            size: req.file.size
        };
        writeAudioMetadata(metadata);
        
        console.log('Audio uploaded:', originalName);
        
        res.json({ 
            success: true, 
            filename: req.file.filename, 
            originalName: originalName,
            url: audioUrl,
            thumbnail: `/thumbnails/${thumbnailName}`,
            size: req.file.size,
            type: 'audio'
        });
        
    } catch (error) {
        console.error('Upload error:', error);
        res.json({ 
            success: true, 
            filename: req.file.filename, 
            originalName: originalName,
            url: audioUrl,
            thumbnail: null,
            size: req.file.size,
            type: 'audio',
            warning: 'Audio uploaded but thumbnail generation failed'
        });
    }
});

// API xóa audio
app.delete('/api/audio/:filename', (req, res) => {
    let filename = req.params.filename;
    
    try {
        filename = decodeURIComponent(filename);
    } catch (e) {
        console.log('Filename decoding failed, using original:', filename);
    }
    
    if (filename.includes('..') || filename.includes('/') || filename.includes('\\')) {
        return res.status(400).json({ error: 'Tên file không hợp lệ' });
    }
    
    const filePath = path.join(audioDir, filename);
    
    if (!fs.existsSync(filePath)) {
        return res.status(404).json({ error: 'File không tồn tại' });
    }
    
    // Xóa file audio
    fs.unlink(filePath, (err) => {
        if (err) {
            console.error('Error deleting file:', err);
            return res.status(500).json({ error: 'Không thể xóa file' });
        }
        
        // Xóa thumbnail
        const thumbnailName = 'audio-' + path.basename(filename, path.extname(filename)) + '.jpg';
        const thumbnailPath = path.join(thumbnailsDir, thumbnailName);
        if (fs.existsSync(thumbnailPath)) {
            fs.unlinkSync(thumbnailPath);
        }
        
        // Xóa metadata
        const metadata = readAudioMetadata();
        delete metadata[filename];
        writeAudioMetadata(metadata);
        
        console.log('Audio deleted:', filename);
        res.json({ success: true, message: 'Đã xóa audio' });
    });
});

// API xóa video (giữ nguyên)
app.delete('/api/videos/:filename', (req, res) => {
    let filename = req.params.filename;
    
    try {
        filename = decodeURIComponent(filename);
    } catch (e) {
        console.log('Filename decoding failed, using original:', filename);
    }
    
    if (filename.includes('..') || filename.includes('/') || filename.includes('\\')) {
        return res.status(400).json({ error: 'Tên file không hợp lệ' });
    }
    
    const filePath = path.join(uploadsDir, filename);
    
    if (!fs.existsSync(filePath)) {
        return res.status(404).json({ error: 'File không tồn tại' });
    }
    
    fs.unlink(filePath, (err) => {
        if (err) {
            console.error('Error deleting file:', err);
            return res.status(500).json({ error: 'Không thể xóa file' });
        }
        
        const thumbnailName = path.basename(filename, path.extname(filename)) + '.jpg';
        const thumbnailPath = path.join(thumbnailsDir, thumbnailName);
        if (fs.existsSync(thumbnailPath)) {
            fs.unlinkSync(thumbnailPath);
        }
        
        const metadata = readMetadata();
        delete metadata[filename];
        writeMetadata(metadata);
        
        console.log('Video deleted:', filename);
        res.json({ success: true, message: 'Đã xóa video' });
    });
});

// Socket.io với hỗ trợ audio
io.on('connection', (socket) => {
    console.log('User connected:', socket.id);

    socket.on('joinGroup', (data) => {
        const groupName = data.groupName || 'default';
        const roomName = `group_${groupName}`;
        
        const rooms = Object.keys(socket.rooms);
        rooms.forEach(room => {
            if (room !== socket.id) {
                socket.leave(room);
            }
        });
        
        socket.join(roomName);
        clientGroups.set(socket.id, groupName);
        
        console.log(`Client ${socket.id} joined room: ${roomName}`);
        
        if (groupStates.has(groupName)) {
            const groupState = groupStates.get(groupName);
            socket.emit('initialState', groupState);
        }
        
        socket.emit('groupJoined', {
            groupName: groupName,
            success: true,
            message: `Đã tham gia nhóm: ${groupName}`
        });
    });

    socket.on('switchVideo', (data) => {
        if (data && data.video) {
            const groupName = clientGroups.get(socket.id);
            if (!groupName) return;
            
            console.log(`Group ${groupName} switching video to:`, data.video);
            
            groupStates.set(groupName, {
                video: data.video,
                time: 0,
                playing: false
            });
            
            socket.to(`group_${groupName}`).emit('videoChanged', { 
                video: data.video,
                time: 0
            });
        }
    });

    // Thêm socket cho audio control
    socket.on('switchAudio', (data) => {
        if (data && data.audio) {
            const groupName = clientGroups.get(socket.id);
            if (!groupName) return;
            
            console.log(`Group ${groupName} switching audio to:`, data.audio);
            
            socket.to(`group_${groupName}`).emit('audioChanged', { 
                audio: data.audio,
                playing: data.playing || false
            });
        }
    });

    socket.on('remotePlay', (data) => {
        const groupName = clientGroups.get(socket.id);
        if (!groupName) return;
        
        socket.to(`group_${groupName}`).emit('doPlay', {
            time: data.time || 0
        });
    });

    socket.on('remotePause', (data) => {
        const groupName = clientGroups.get(socket.id);
        if (!groupName) return;
        
        socket.to(`group_${groupName}`).emit('doPause', {
            time: data.time || 0
        });
    });

    socket.on('remoteStop', () => {
        const groupName = clientGroups.get(socket.id);
        if (!groupName) return;
        
        if (groupStates.has(groupName)) {
            const state = groupStates.get(groupName);
            state.time = 0;
            state.playing = false;
            groupStates.set(groupName, state);
        }
        
        socket.to(`group_${groupName}`).emit('doStop');
    });

    // Audio control
    socket.on('remoteAudioPlay', () => {
        const groupName = clientGroups.get(socket.id);
        if (!groupName) return;
        
        socket.to(`group_${groupName}`).emit('doAudioPlay');
    });

    socket.on('remoteAudioPause', () => {
        const groupName = clientGroups.get(socket.id);
        if (!groupName) return;
        
        socket.to(`group_${groupName}`).emit('doAudioPause');
    });

    socket.on('remoteAudioStop', () => {
        const groupName = clientGroups.get(socket.id);
        if (!groupName) return;
        
        socket.to(`group_${groupName}`).emit('doAudioStop');
    });

    socket.on('remoteAudioVolume', (data) => {
        const groupName = clientGroups.get(socket.id);
        if (!groupName) return;
        
        socket.to(`group_${groupName}`).emit('doAudioVolume', {
            volume: data.volume
        });
    });

    socket.on('disconnect', () => {
        console.log('User disconnected:', socket.id);
        clientGroups.delete(socket.id);
    });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`🚀 Server running on http://localhost:${PORT}`);
    console.log('👥 Client grouping enabled');
    console.log('🎵 Audio support enabled');
    console.log('🖼️ Thumbnail generation enabled');
});