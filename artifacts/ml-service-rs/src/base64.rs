const ALPHABET: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

pub(crate) fn encode(bytes: &[u8]) -> String {
    let mut text = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let a = chunk[0];
        let b = chunk.get(1).copied().unwrap_or_default();
        let c = chunk.get(2).copied().unwrap_or_default();
        text.push(ALPHABET[(a >> 2) as usize] as char);
        text.push(ALPHABET[((a & 3) << 4 | b >> 4) as usize] as char);
        text.push(if chunk.len() >= 2 {
            ALPHABET[((b & 15) << 2 | c >> 6) as usize] as char
        } else {
            '='
        });
        text.push(if chunk.len() == 3 {
            ALPHABET[(c & 63) as usize] as char
        } else {
            '='
        });
    }
    text
}

pub(crate) fn decode(text: &str) -> Option<Vec<u8>> {
    let input = text.as_bytes();
    if !input.len().is_multiple_of(4) {
        return None;
    }
    let mut bytes = Vec::with_capacity(input.len() / 4 * 3);
    let mut groups = input.chunks_exact(4).peekable();
    while let Some(group) = groups.next() {
        let a = sextet(group[0])?;
        let b = sextet(group[1])?;
        bytes.push(a << 2 | b >> 4);
        match (group[2], group[3]) {
            (b'=', b'=') if groups.peek().is_none() => {}
            (third, b'=') if groups.peek().is_none() => {
                bytes.push(b << 4 | sextet(third)? >> 2);
            }
            (third, fourth) => {
                let c = sextet(third)?;
                let d = sextet(fourth)?;
                bytes.push(b << 4 | c >> 2);
                bytes.push(c << 6 | d);
            }
        }
    }
    Some(bytes)
}

fn sextet(byte: u8) -> Option<u8> {
    match byte {
        b'A'..=b'Z' => Some(byte - b'A'),
        b'a'..=b'z' => Some(byte - b'a' + 26),
        b'0'..=b'9' => Some(byte - b'0' + 52),
        b'+' => Some(62),
        b'/' => Some(63),
        _ => None,
    }
}
