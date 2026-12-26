import type { StickerCopy } from '../sticker-copy';

const ko: StickerCopy = {
    title: '스티커 인쇄 미리보기',
    lead: 'Chip의 아이템 보관소에서 그림을 골라 노트북, 휴대폰 또는 상자 위에 놓아 어떻게 인쇄되는지 보세요.',
    inventory: 'Chip의 스티커 보관소',
    group: {
        garage: '차고',
        station: '역',
        family: '가족',
    },
    target: {
        laptop: '노트북',
        phone: '휴대폰',
        box: '상자',
    },
    pickSticker: '스티커를 고른 뒤 사물을 탭하여 인쇄하세요.',
    placed: '스티커 {n}개를 인쇄했습니다',
    remove: '이 스티커 제거',
    clear: '전부 제거',
    empty: '아직 스티커를 인쇄하지 않았습니다. 위에서 그림을 고르고 사물을 탭하세요.',
    hint: '드래그로 둘러보고, Ctrl + 휠로 확대합니다.',
    loading: 'Chip이 스티커 미리보기를 열고 있습니다…',
};

export default ko;
