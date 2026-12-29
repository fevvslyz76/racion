# Генератор EAN-13 -> Y4M (видео для фальшивой камеры Chromium). Проверка контрольной цифры.
import sys
L = ['0001101','0011001','0010011','0111101','0100011','0110001','0101111','0111011','0110111','0001011']
G = ['0100111','0110011','0011011','0100001','0011101','0111001','0000101','0010001','0001001','0010111']
R = ['1110010','1100110','1101100','1000010','1011100','1001110','1010000','1000100','1001000','1110100']
PAR = ['LLLLLL','LLGLGG','LLGGLG','LLGGGL','LGLLGG','LGGLLG','LGGGLL','LGLGLG','LGLGGL','LGGLGL']

def check(d12):
    s = sum(int(c) * (3 if i % 2 else 1) for i, c in enumerate(d12))
    return str((10 - s % 10) % 10)

def bits(code):
    assert len(code) == 13 and code[:12].isdigit() and check(code[:12]) == code[12], 'bad checksum'
    pat = PAR[int(code[0])]
    b = '101'
    for i, ch in enumerate(code[1:7]):
        b += (L if pat[i] == 'L' else G)[int(ch)]
    b += '01010'
    for ch in code[7:13]:
        b += R[int(ch)]
    b += '101'
    return b

def bits8(code):
    # EAN-8: 4 цифры левой половины (кодировка L), 4 — правой (R), защитные 101 / 01010 / 101
    assert len(code) == 8 and code.isdigit(), 'EAN-8: нужно 8 цифр'
    assert check(code[:7]) == code[7], 'EAN-8: bad checksum'
    b = '101'
    for ch in code[:4]:
        b += L[int(ch)]
    b += '01010'
    for ch in code[4:]:
        b += R[int(ch)]
    b += '101'
    return b

if __name__ == '__main__':
    # использование: make_ean.py <EAN-13 | EAN-8 | UPC-A (12 цифр) | blank> <выходной.y4m>
    code, out = sys.argv[1], sys.argv[2]
    W, H = 640, 480
    m = 4
    Y = bytearray([255]) * (W * H)           # blank: пустой белый кадр без штрихкода
    if code != 'blank':
        # 8 цифр — EAN-8; 12 цифр — UPC-A (кодируется как EAN-13 с ведущим нулём)
        bar = bits8(code) if len(code) == 8 else bits(code if len(code) == 13 else '0' + code)
        bw = len(bar) * m
        x0 = (W - bw) // 2
        y0, bh = 60, 260
        for i, c in enumerate(bar):
            if c == '1':
                for x in range(x0 + i * m, x0 + (i + 1) * m):
                    for y in range(y0, y0 + bh):
                        Y[y * W + x] = 0
    frame = b'FRAME\n' + bytes(Y) + bytes([128]) * (W * H // 2)
    with open(out, 'wb') as f:
        f.write(b'YUV4MPEG2 W640 H480 F15:1 Ip A1:1 C420jpeg\n')
        for _ in range(30):
            f.write(frame)
    print('ok', code, out)
