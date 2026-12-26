import type { StickerCopy } from '../sticker-copy';

const zh: StickerCopy = {
    title: '贴纸打印预览',
    lead: '从 Chip 的物品库里选一张图，拖到笔记本电脑、手机或盒子上，预览打印效果。',
    inventory: 'Chip 的贴纸库',
    group: {
        garage: '车库',
        station: '站点',
        family: '一家人',
    },
    target: {
        laptop: '笔记本电脑',
        phone: '手机',
        box: '盒子',
    },
    pickSticker: '选一张贴纸，然后点击物体来打印。',
    placed: '已打印 {n} 张贴纸',
    remove: '移除这张贴纸',
    clear: '全部移除',
    empty: '还没有打印贴纸。在上方选一张图，然后点击物体。',
    hint: '拖动可环视，Ctrl + 滚轮可缩放。',
    loading: 'Chip 正在打开贴纸预览…',
};

export default zh;
